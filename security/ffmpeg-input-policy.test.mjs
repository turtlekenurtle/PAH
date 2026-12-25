import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {existsSync, mkdtempSync, readFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {spawn, spawnSync} from 'node:child_process';
import {createRequire} from 'node:module';
import {fileURLToPath, pathToFileURL} from 'node:url';

const appRoot = process.env.PAH_APP_ROOT ?? path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const appRequire = createRequire(path.join(appRoot, 'package.json'));
const ffmpeg = appRequire('fluent-ffmpeg');
const distRoot = process.env.PAH_DIST_ROOT ?? path.join(appRoot, 'dist');
const {HLS_INPUT_OPTIONS, youtubeInputOptions} = await import(pathToFileURL(path.join(distRoot, 'downloaders/task/FFmpegInputPolicy.js')).href);
const source = file => readFileSync(path.join(appRoot, file), 'utf8');
const ffmpegVersion = spawnSync('ffmpeg', ['-version'], {encoding: 'utf8'}).stdout?.match(/ffmpeg version (\d+\.\d+(?:\.\d+)?)/)?.[1];
const ffmpegFailure = (label, args, result) => `${label}: ${JSON.stringify({
  args,
  status: result.status,
  signal: result.signal ?? null,
  error: result.error?.message ?? null,
  stdout: result.stdout ?? '',
  stderr: result.stderr ?? ''
})}`;

test('YouTube inputs select only mapped local media demuxers', () => {
  assert.deepEqual(youtubeInputOptions('mp4'), ['-f', 'mov']);
  assert.deepEqual(youtubeInputOptions('m4a'), ['-f', 'mov']);
  assert.deepEqual(youtubeInputOptions('3gp'), ['-f', 'mov']);
  assert.deepEqual(youtubeInputOptions('flv'), ['-f', 'flv']);
  assert.deepEqual(youtubeInputOptions('webm'), ['-f', 'matroska']);
  assert.deepEqual(youtubeInputOptions('.MP4'), ['-f', 'mov']);
  assert.throws(() => youtubeInputOptions(undefined), /Unsupported YouTube stream container/);
  assert.throws(() => youtubeInputOptions('mpd'), /Unsupported YouTube stream container/);
});

test('input options are attached to each input and precede its -i argument', () => {
  const command = ffmpeg()
    .input('http://127.0.0.1/master.m3u8')
    .inputOptions(...HLS_INPUT_OPTIONS)
    .output('/dev/null');
  const args = command._getArguments();
  const inputIndex = args.indexOf('-i');
  assert.ok(inputIndex > 1);
  assert.deepEqual(args.slice(0, inputIndex), [...HLS_INPUT_OPTIONS]);
  assert.equal(args[inputIndex + 1], 'http://127.0.0.1/master.m3u8');

  if (existsSync(path.join(appRoot, 'src'))) {
    const base = source('src/downloaders/task/FFmpegDownloadTaskBase.ts');
    assert.match(base, /command\.inputOptions\(\.\.\._options\)/);
    const youtube = source('src/downloaders/task/YouTubeDownloadTask.ts');
    assert.match(youtube, /options: __getInputOptions\(stream\.video\)/);
    assert.match(youtube, /options: __getInputOptions\(stream\.audio\)/);
    assert.match(youtube, /options: __getInputOptions\(stream\.stream\)/);
  }
});

test('HLS policy is explicit, narrowly allowlisted, and excludes local/concat protocols', () => {
  assert.deepEqual(HLS_INPUT_OPTIONS.slice(0, 2), ['-f', 'hls']);
  const allowed = HLS_INPUT_OPTIONS[HLS_INPUT_OPTIONS.indexOf('-allowed_extensions') + 1].split(',');
  for (const ext of ['m3u8', 'ts', 'mpegts', 'm4s', 'mp4', 'm4a', 'aac', 'mp3', 'vtt', 'webvtt']) {
    assert.ok(allowed.includes(ext), `missing expected HLS extension ${ext}`);
  }
  for (const ext of ['mpd', 'html', 'xml']) assert.ok(!allowed.includes(ext));
  const protocols = HLS_INPUT_OPTIONS[HLS_INPUT_OPTIONS.indexOf('-protocol_whitelist') + 1].split(',');
  assert.deepEqual(protocols, ['http', 'https', 'tcp', 'tls']);
  assert.ok(!protocols.includes('file'));
  assert.ok(!protocols.includes('concat'));
  assert.ok(!HLS_INPUT_OPTIONS.includes('-extension_picky'));
  if (existsSync(path.join(appRoot, 'src'))) {
    assert.match(source('src/downloaders/task/M3U8DownloadTask.ts'), /\.\.\.HLS_INPUT_OPTIONS/);
  }
});

test('synthetic HLS works; malformed, MPD, and disallowed nested inputs fail closed', async (t) => {
  assert.ok(ffmpegVersion, 'ffmpeg must be available for synthetic demuxer acceptance');
  const root = mkdtempSync(path.join(tmpdir(), 'pah-ffmpeg-policy-'));
  const media = path.join(root, 'segment.ts');
  const createArgs = [
    '-nostdin', '-hide_banner', '-loglevel', 'error', '-f', 'lavfi',
    '-i', 'color=c=black:s=320x240:r=25', '-frames:v', '75', '-an',
    '-c:v', 'mpeg2video', '-f', 'mpegts', media
  ];
  const created = spawnSync('ffmpeg', createArgs, {encoding: 'utf8', timeout: 10000});
  assert.equal(created.status, 0, ffmpegFailure('synthetic FFmpeg TS fixture generation failed', createArgs, created));
  const probeArgs = [
    '-v', 'error', '-show_entries', 'format=format_name:stream=codec_type,codec_name,width,height,r_frame_rate',
    '-of', 'json', media
  ];
  const probed = spawnSync('ffprobe', probeArgs, {encoding: 'utf8', timeout: 10000});
  assert.equal(probed.status, 0, ffmpegFailure('synthetic FFmpeg TS fixture probe failed', probeArgs, probed));
  let probe;
  try {
    probe = JSON.parse(probed.stdout);
  } catch (error) {
    assert.fail(`${ffmpegFailure('synthetic FFmpeg TS fixture probe returned invalid JSON', probeArgs, probed)}; parse error: ${error.message}`);
  }
  assert.ok(probe.format?.format_name?.split(',').includes('mpegts'), ffmpegFailure('synthetic TS fixture was not detected as mpegts', probeArgs, probed));
  assert.ok(probe.streams?.some(stream => stream.codec_type === 'video' && stream.codec_name === 'mpeg2video' && stream.width === 320 && stream.height === 240 && stream.r_frame_rate === '25/1'), ffmpegFailure('synthetic TS fixture lacks the expected MPEG-2 video stream', probeArgs, probed));
  const segment = readFileSync(media);
  const fmp4PlaylistPath = path.join(root, 'fmp4.m3u8');
  const fmp4Args = [
    '-nostdin', '-hide_banner', '-loglevel', 'error', '-f', 'lavfi',
    '-i', 'color=c=black:s=320x240:r=25', '-frames:v', '75', '-an',
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-hls_segment_type', 'fmp4',
    '-hls_playlist_type', 'vod', '-hls_time', '10', '-hls_segment_filename', path.join(root, 'frag%03d.m4s'),
    fmp4PlaylistPath
  ];
  const fmp4Created = spawnSync('ffmpeg', fmp4Args, {encoding: 'utf8', timeout: 10000});
  assert.equal(fmp4Created.status, 0, ffmpegFailure('synthetic FFmpeg fMP4 fixture generation failed', fmp4Args, fmp4Created));
  const fmp4Playlist = readFileSync(fmp4PlaylistPath, 'utf8');
  assert.match(fmp4Playlist, /#EXTINF:3(?:\.0+)?,/, `synthetic fMP4 playlist duration must match 75 frames at 25 FPS: ${fmp4Playlist}`);
  const fmp4Files = ['fmp4.m3u8', 'init.mp4', 'frag000.m4s'];
  const requests = [];
  const files = new Map([
    ['/master.m3u8', Buffer.from('#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1000\n/media.m3u8\n')],
    ['/media.m3u8', Buffer.from('#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:3\n#EXTINF:3.000,\n/segment.ts\n#EXT-X-ENDLIST\n')],
    ['/segment.ts', segment],
    ...fmp4Files.map(name => [`/${name}`, readFileSync(path.join(root, name))]),
    ['/fmp4-playlist.m3u8', readFileSync(fmp4PlaylistPath)],
    ['/malformed.m3u8', Buffer.from('#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=not-a-number\nnot-a-playlist-item\n')],
    ['/malformed-media.m3u8', Buffer.from('#EXTM3U\n#EXT-X-TARGETDURATION:2\n#EXTINF:1,\n/malformed-segment.ts\n#EXT-X-ENDLIST\n')],
    ['/malformed-segment.ts', Buffer.from('not an MPEG transport stream')],
    ['/manifest.m3u8', Buffer.from('<?xml version="1.0"?><MPD xmlns="urn:mpeg:dash:schema:mpd:2011" type="static" profiles="urn:mpeg:dash:profile:isoff-on-demand:2011"><Period/></MPD>')],
    ['/manifest.mpd', Buffer.from('<?xml version="1.0"?><MPD xmlns="urn:mpeg:dash:schema:mpd:2011" type="static" profiles="urn:mpeg:dash:profile:isoff-on-demand:2011"><Period/></MPD>')],
    ['/nested-mpd.m3u8', Buffer.from('#EXTM3U\n#EXT-X-TARGETDURATION:2\n#EXTINF:1,\n/manifest.mpd\n#EXT-X-ENDLIST\n')],
    ['/mismatch.m4s', Buffer.from('<?xml version="1.0"?><MPD xmlns="urn:mpeg:dash:schema:mpd:2011" type="static" profiles="urn:mpeg:dash:profile:isoff-on-demand:2011"><Period/></MPD>')],
    ['/file-playlist.m3u8', Buffer.from('#EXTM3U\n#EXT-X-TARGETDURATION:2\n#EXTINF:1,\nfile:///tmp/pah-policy-synthetic.ts\n#EXT-X-ENDLIST\n')]
  ]);
  const server = createServer((req, res) => {
    requests.push(req.url);
    const body = files.get(req.url);
    if (!body) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, {'content-type': req.url.endsWith('.m3u8') ? 'application/vnd.apple.mpegurl' : 'application/octet-stream'});
    res.end(body);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    rmSync(root, {recursive: true, force: true});
  });
  const address = server.address();
  const url = route => `http://127.0.0.1:${address.port}${route}`;
  const run = route => new Promise((resolve, reject) => {
    const args = [
      '-nostdin', '-hide_banner', '-loglevel', 'error', ...HLS_INPUT_OPTIONS,
      '-i', url(route), '-map', '0:v:0', '-abort_on', 'empty_output', '-f', 'null', '-'
    ];
    const child = spawn('ffmpeg', args, {stdio: ['ignore', 'pipe', 'pipe']});
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', chunk => { stdout += chunk; });
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', chunk => { stderr += chunk; });
    const timer = setTimeout(() => child.kill('SIGKILL'), 5000);
    child.on('error', reject);
    child.on('close', (status, signal) => {
      clearTimeout(timer);
      resolve({status, signal, stdout, stderr, args});
    });
  });
  const assertRejected = (result, label, route) => {
    assert.equal(result.signal, null, ffmpegFailure(`${label} must exit normally, not by signal/timeout`, result.args, result));
    assert.ok(Number.isInteger(result.status) && result.status !== 0, ffmpegFailure(label, result.args, result));
    assert.ok(requests.includes(route), `${label}: expected synthetic HTTP fixture ${route} was not requested`);
  };

  const master = await run('/master.m3u8');
  assert.equal(master.status, 0, ffmpegFailure('valid nested HLS playlist and TS segment should work', master.args, master));
  const fmp4 = await run('/fmp4-playlist.m3u8');
  assert.equal(fmp4.status, 0, ffmpegFailure('valid HLS fMP4 init and media segments should work', fmp4.args, fmp4));
  const malformed = await run('/malformed.m3u8');
  assertRejected(malformed, 'malformed playlist must fail', '/malformed.m3u8');
  const malformedMedia = await run('/malformed-media.m3u8');
  assertRejected(malformedMedia, 'malformed nested media must fail', '/malformed-media.m3u8');
  const topLevelMpd = await run('/manifest.m3u8');
  assertRejected(topLevelMpd, 'top-level MPD must not be parsed by DASH autodetection', '/manifest.m3u8');
  const beforeFile = requests.filter(url => url === '/tmp/pah-policy-synthetic.ts').length;
  const filePlaylist = await run('/file-playlist.m3u8');
  assertRejected(filePlaylist, 'file protocol must be denied', '/file-playlist.m3u8');
  assert.equal(requests.filter(url => url === '/tmp/pah-policy-synthetic.ts').length, beforeFile);

  const nested = await run('/manifest.m3u8');
  assertRejected(nested, 'top-level MPD must be rejected on repeat', '/manifest.m3u8');
  const disallowed = await run('/nested-mpd.m3u8');
  assertRejected(disallowed, 'nested MPD extension must be rejected by the HLS allowlist', '/nested-mpd.m3u8');
  const [major, minor, patch] = ffmpegVersion.split('.').map(Number);
  const hasStrictExtensionOption = major > 7 || (major === 7 && (minor > 1 || (minor === 1 && patch >= 1)));
  const nestedMpdRequests = requests.filter(request => request === '/manifest.mpd').length;
  assert.equal(
    nestedMpdRequests,
    hasStrictExtensionOption ? 0 : 1,
    `FFmpeg ${ffmpegVersion} nested MPD request count must reflect strict extension handling (request count ${nestedMpdRequests})`
  );
  await t.test('pinned-era FFmpeg strict HLS matching rejects MPD bytes inside an allowed segment suffix', {
    skip: !hasStrictExtensionOption && `local FFmpeg ${ffmpegVersion} predates extension_picky; run in the pinned FFmpeg 7.1.6 container`
  }, async () => {
    const playlist = Buffer.from('#EXTM3U\n#EXT-X-TARGETDURATION:2\n#EXTINF:1,\n/mismatch.m4s\n#EXT-X-ENDLIST\n');
    files.set('/mismatch-playlist.m3u8', playlist);
    const mismatch = await run('/mismatch-playlist.m3u8');
    assertRejected(mismatch, 'strict FFmpeg extension matching must reject XML/DASH bytes in an allowed segment suffix', '/mismatch-playlist.m3u8');
    assert.match(
      mismatch.stderr,
      /detected format .* extension .* mismatches allowed extensions/i,
      ffmpegFailure('disguised MPD fixture must fail specifically at FFmpeg format/extension validation', mismatch.args, mismatch)
    );
    assert.equal(requests.filter(request => request === '/mismatch.m4s').length, 1, 'disguised MPD fixture must have been served before rejection');
  });
});
