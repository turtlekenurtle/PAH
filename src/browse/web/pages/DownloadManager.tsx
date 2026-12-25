import { useCallback, useEffect, useState } from 'react';
import { Alert, Badge, Button, Card, Container, Form, ProgressBar, Stack } from 'react-bootstrap';
import { useAPI } from '../contexts/APIProvider';
import { type AccountConnectionStatus, type DownloadJob, type PatreonOAuthStatus } from '../../types/DownloadJob';

const connectionLabels: Record<AccountConnectionStatus['state'], string> = {
  not_connected: 'No protected account credential configured',
  verifying: 'Verifying connection',
  connected: 'Connected',
  expired: 'Connection expired',
  insufficient_permissions: 'Account lacks required access',
  unavailable: 'Patreon verification service error'
};

const stateVariants: Record<DownloadJob['state'], string> = {
  queued: 'secondary',
  running: 'primary',
  cancelling: 'warning',
  completed: 'success',
  failed: 'danger',
  cancelled: 'secondary'
};

const oauthLabels: Record<PatreonOAuthStatus['state'], string> = {
  not_configured: 'OAuth client credentials not configured',
  not_connected: 'Not connected',
  authorization_pending: 'Authorization pending',
  connected: 'Patreon identity authorized',
  denied: 'Authorization denied',
  expired: 'Authorization expired',
  insufficient_permissions: 'Required OAuth permissions were not granted',
  unavailable: 'Patreon authorization could not be verified'
};

const retrievalLabels: Record<DownloadJob['retrieval'], string> = {
  unverified: 'Archive result could not be verified',
  retrieved: 'Accessible media files are present in the archive',
  up_to_date: 'Up to date — existing media was verified; no new content media was needed',
  preview_only: 'Only preview media files are present in the archive',
  inaccessible: 'The target was reported inaccessible',
  partial: 'Some media was archived; other items failed or were inaccessible',
  metadata_only: 'Post metadata is archived; no media files are present',
  failed: 'Retrieval failed',
  credentialed_attempt: 'Legacy job result — credential use did not verify content access',
  preview: 'Legacy job result — retrieval details unavailable'
};

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KiB', 'MiB', 'GiB', 'TiB'];
  let value = bytes / 1024;
  let index = 0;
  while (value >= 1024 && index < units.length - 1) { value /= 1024; index++; }
  return `${value.toFixed(1)} ${units[index]}`;
}

function formatElapsed(ms: number) {
  const seconds = Math.floor(ms / 1000);
  if (seconds < 60) return `${seconds}s`;
  return `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
}

function DownloadManager() {
  const { api } = useAPI();
  const [connection, setConnection] = useState<AccountConnectionStatus | null>(null);
  const [oauth, setOAuth] = useState<PatreonOAuthStatus | null>(null);
  const [jobs, setJobs] = useState<DownloadJob[]>([]);
  const [storageBytes, setStorageBytes] = useState<number | null>(null);
  const [target, setTarget] = useState('');
  const [importCreator, setImportCreator] = useState('');
  const [importCreatorURL, setImportCreatorURL] = useState('');
  const [importPostURL, setImportPostURL] = useState('');
  const [importTitle, setImportTitle] = useState('');
  const [importFile, setImportFile] = useState<File | null>(null);
  const [importMessage, setImportMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const [status, oauthStatus, currentJobs, usage] = await Promise.all([
        api.getAccountStatus(),
        api.getPatreonOAuthStatus(),
        api.getDownloadJobs(),
        api.getDownloadStorageUsage()
      ]);
      setConnection(status);
      setOAuth(oauthStatus);
      setJobs(currentJobs);
      setStorageBytes(usage);
      setError(null);
    }
    catch {
      setError('Could not load download manager status.');
    }
  }, [api]);

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => void refresh(), 2000);
    return () => window.clearInterval(timer);
  }, [refresh]);

  const verifyConnection = async () => {
    setBusy(true);
    setError(null);
    try {
      setConnection(await api.connectAccount());
    }
    catch {
      setError('Connection verification failed.');
    }
    finally {
      setBusy(false);
      void refresh();
    }
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.submitDownload(target);
      setTarget('');
      await refresh();
    }
    catch {
      setError('Could not queue this target. Check that it is a supported Patreon URL.');
    }
    finally {
      setBusy(false);
    }
  };

  const cancel = async (id: string) => {
    try {
      await api.cancelDownload(id);
      await refresh();
    }
    catch {
      setError('Could not cancel this download.');
    }
  };

  const retry = async (id: string) => {
    try { await api.retryDownload(id); await refresh(); }
    catch { setError('This job could not be retried. Retry limit or queue capacity may have been reached.'); }
  };

  const importMemberFile = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!importFile) return;
    setBusy(true);
    setError(null);
    setImportMessage(null);
    try {
      const intent = await api.createMemberImport({
        creator: importCreator, creatorURL: importCreatorURL || undefined,
        postURL: importPostURL, title: importTitle, filename: importFile.name
      });
      if (importFile.size > intent.maxBytes) throw new Error('File exceeds limit');
      const result = await api.uploadMemberImport(intent.id, importFile);
      setImportMessage(result.duplicate
        ? `This file was already archived as ${result.filename}.`
        : `Imported ${result.filename}. It is now available in the archive.`);
      setImportFile(null);
    }
    catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not import this file.');
    }
    finally { setBusy(false); }
  };

  return (
    <Container className="py-4" style={{ maxWidth: '58rem' }}>
      <h1 className="h3 mb-4">Download manager</h1>
      {error ? <Alert variant="danger" role="alert">{error}</Alert> : null}

      <Card className="mb-4">
        <Card.Body>
          <Stack direction="horizontal" className="justify-content-between align-items-start" gap={3}>
            <div>
              <h2 className="h5">Patreon account</h2>
              <p className="mb-1" aria-live="polite">
                Status: <strong>{connection ? connectionLabels[connection.state] : 'Loading'}</strong>
              </p>
              <small className="text-body-secondary">
                This is the separate protected-cookie provider. OAuth authorization below does not replace or feed browser cookies. Without a protected cookie, downloader jobs remain preview-only.
              </small>
              {connection?.expiresAt ? (
                <div><small>Credential expires {new Date(connection.expiresAt).toLocaleString()}</small></div>
              ) : null}
            </div>
            <Button
              variant="outline-primary"
              onClick={() => void verifyConnection()}
              disabled={busy || connection?.state === 'verifying'}
            >
              Verify connection
            </Button>
          </Stack>
        </Card.Body>
      </Card>

      <Card className="mb-4">
        <Card.Body>
          <Stack direction="horizontal" className="justify-content-between align-items-start" gap={3}>
            <div>
              <h2 className="h5">Patreon OAuth</h2>
              <p className="mb-1" aria-live="polite">Status: <strong>{oauth ? oauthLabels[oauth.state] : 'Loading'}</strong></p>
              {oauth?.state === 'connected' ? (
                <p className="mb-1">{oauth.membershipVerified
                  ? `Memberships verified: ${oauth.membershipCount}; active: ${oauth.activeMembershipCount}.`
                  : 'Patreon identity verified; membership data was not returned in a recognized form.'}</p>
              ) : null}
              {oauth && oauth.diagnosticCode !== 'none' ? (
                <p className="mb-1" role="status">
                  Diagnostic: <code>{oauth.diagnosticCode}</code> at <code>{oauth.diagnosticStage}</code>
                  {oauth.httpStatus ? ` (HTTP ${oauth.httpStatus})` : ''}.
                </p>
              ) : null}
              {oauth?.tokenResponseShape ? (
                <details className="mt-2">
                  <summary>Token response shape</summary>
                  <dl className="mb-0 small">
                    {(['access_token', 'refresh_token', 'token_type', 'expires_in', 'scope'] as const).map(field => {
                      const item = oauth.tokenResponseShape?.[field];
                      return <div key={field}><dt className="d-inline">{field}: </dt><dd className="d-inline">{item?.present ? 'present' : 'absent'}, {item?.type}, {item?.outcome}</dd></div>;
                    })}
                  </dl>
                </details>
              ) : null}
              <small className="text-body-secondary">
                OAuth verifies your Patreon identity and memberships. Patreon’s documented API does not provide PAH a patron-scoped post and media retrieval endpoint; content retrieval remains unsupported and OAuth does not enable downloads.
              </small>
              {oauth?.expiresAt ? <div><small>Authorization expires {new Date(oauth.expiresAt).toLocaleString()}</small></div> : null}
            </div>
            {oauth?.state === 'not_configured' ? (
              <Button variant="outline-primary" disabled>Connect with Patreon</Button>
            ) : (
              <a className="btn btn-outline-primary flex-shrink-0" href="/auth/patreon/start">Connect with Patreon</a>
            )}
          </Stack>
        </Card.Body>
      </Card>

      <Card className="mb-4">
        <Card.Body>
          <h2 className="h5">Queue a download</h2>
          <Form onSubmit={event => { void submit(event); }}>
            <Form.Group className="mb-3" controlId="download-target">
              <Form.Label>Patreon URL</Form.Label>
              <Form.Control
                type="url"
                value={target}
                onChange={event => setTarget(event.target.value)}
                placeholder="https://www.patreon.com/creator/posts"
                maxLength={2048}
                required
              />
              <Form.Text>Use a supported Patreon creator, post, collection, shop, or product URL.</Form.Text>
            </Form.Group>
            <Button type="submit" disabled={busy}>Add to queue</Button>
          </Form>
        </Card.Body>
      </Card>

      <Card className="mb-4">
        <Card.Body>
          <h2 className="h5">Import a member download</h2>
          <p className="text-body-secondary">Download the original file through Patreon in Safari, then select it here. PAH does not read browser sessions or download the file for you.</p>
          <Form onSubmit={event => { void importMemberFile(event); }}>
            <Form.Group className="mb-3" controlId="import-creator"><Form.Label>Creator name</Form.Label><Form.Control value={importCreator} onChange={event => setImportCreator(event.target.value)} maxLength={160} required /></Form.Group>
            <Form.Group className="mb-3" controlId="import-creator-url"><Form.Label>Creator page URL (optional)</Form.Label><Form.Control type="url" value={importCreatorURL} onChange={event => setImportCreatorURL(event.target.value)} placeholder="https://www.patreon.com/creator" /></Form.Group>
            <Form.Group className="mb-3" controlId="import-post-url"><Form.Label>Member post URL</Form.Label><Form.Control type="url" value={importPostURL} onChange={event => setImportPostURL(event.target.value)} required /></Form.Group>
            <Form.Group className="mb-3" controlId="import-post-title"><Form.Label>Post title</Form.Label><Form.Control value={importTitle} onChange={event => setImportTitle(event.target.value)} maxLength={240} required /></Form.Group>
            <Form.Group className="mb-3" controlId="import-file"><Form.Label>Downloaded original file</Form.Label><Form.Control type="file" onChange={event => setImportFile(event.target.files?.[0] || null)} required /></Form.Group>
            <Button type="submit" disabled={busy || !importFile}>Import into archive</Button>
          </Form>
          {importMessage ? <p className="mt-3 mb-0" role="status">{importMessage}</p> : null}
        </Card.Body>
      </Card>

      <h2 className="h5 mb-3">Jobs</h2>
      <p className="text-body-secondary">Archive storage: {storageBytes === null ? 'Loading' : `${(storageBytes / (1024 ** 3)).toFixed(2)} GB`}</p>
      {jobs.length === 0 ? <p className="text-body-secondary">No download jobs yet.</p> : null}
      <Stack gap={3}>
        {jobs.map(job => (
          <Card key={job.id}>
            <Card.Body>
              <Stack direction="horizontal" className="justify-content-between align-items-start" gap={2}>
                <div className="text-break">{job.target}</div>
                <Badge bg={stateVariants[job.state]}>{job.state}</Badge>
              </Stack>
              {job.progress === null ? (
                job.state === 'running' || job.state === 'cancelling'
                  ? <div className="progress my-3" role="progressbar" aria-label="Download progress percentage unavailable"><div className="progress-bar progress-bar-striped progress-bar-animated" style={{ width: '100%' }} /></div>
                  : <p className="my-3 small text-body-secondary">Progress percentage unavailable</p>
              ) : <ProgressBar className="my-3" now={job.progress} label={`${job.progress}%`} aria-label={`Download progress ${job.progress}%`} variant={job.state === 'failed' ? 'danger' : undefined} />}
              <Stack direction="horizontal" className="justify-content-between align-items-start flex-wrap" gap={2}>
                <div><small className="text-body-secondary">{job.message}</small>
                  <div><small>{retrievalLabels[job.retrieval]}</small></div>
                  <div><small className="text-body-secondary">{job.newlyCompletedFiles === null ? 'Download tasks' : 'New download tasks'}: {job.newlyCompletedFiles ?? job.filesCompleted} completed · {job.filesDiscovered} discovered · {job.filesFailed} failed · {job.filesSkipped} skipped · {formatElapsed(job.elapsedMs)} elapsed</small></div>
                  <div><small className="text-body-secondary">Newly downloaded bytes: {job.newlyDownloadedBytes === null ? 'not available' : formatBytes(job.newlyDownloadedBytes)}</small></div>
                  <div><small className="text-body-secondary">Previously archived content media verified: {job.existingVerifiedFiles === null || job.existingVerifiedBytes === null ? 'not available' : `${job.existingVerifiedFiles} files · ${formatBytes(job.existingVerifiedBytes)}`}</small></div>
                  {job.networkTransferredBytes !== null ? <div><small className="text-body-secondary">Observed network transfer bytes: {formatBytes(job.networkTransferredBytes)}</small></div> : null}
                  {job.mediaCounters ? <div><small className="text-body-secondary">Completed tasks: {job.mediaCounters.galleryImages} gallery images · {job.mediaCounters.attachments} attachments · {job.mediaCounters.videos} videos · {job.mediaCounters.audio} audio · {job.mediaCounters.thumbnails} thumbnails · {job.mediaCounters.campaignAssets} campaign and other assets · {job.mediaCounters.metadataRecords} metadata records processed</small></div> : null}
                  {job.networkTransferredBytes !== null && job.transferRateBytesPerSecond !== null ? <div><small className="text-body-secondary">Current observed network rate {formatBytes(job.transferRateBytesPerSecond)}/s</small></div> : null}
                  {job.networkTransferredBytes !== null && job.averageBytesPerSecond !== null ? <div><small className="text-body-secondary">Average active-transfer rate {formatBytes(job.averageBytesPerSecond)}/s</small></div> : null}
                  {job.networkTransferredBytes !== null && job.jobWideAverageBytesPerSecond !== null ? <div><small className="text-body-secondary">Effective job-wide rate {formatBytes(job.jobWideAverageBytesPerSecond)}/s</small></div> : null}
                  {job.estimatedRemainingSeconds !== null ? <div><small className="text-body-secondary">Estimated remaining {formatElapsed(job.estimatedRemainingSeconds * 1000)}</small></div> : null}
                  <div><small className="text-body-secondary">Attempt {job.attempt + 1} · Updated {new Date(job.updatedAt).toLocaleString()}</small></div>
                </div>
                <Stack direction="horizontal" gap={2}>
                  {job.state === 'queued' || job.state === 'running' ? <Button size="sm" variant="outline-danger" onClick={() => void cancel(job.id)}>Cancel</Button> : null}
                  {(job.state === 'failed' || job.state === 'cancelled') && job.attempt < 3 ? <Button size="sm" variant="outline-primary" onClick={() => void retry(job.id)}>Retry</Button> : null}
                </Stack>
              </Stack>
            </Card.Body>
          </Card>
        ))}
      </Stack>
    </Container>
  );
}

export default DownloadManager;
