import "../assets/styles/PostCard.scss";
import { getArchiveEmbedPresentation } from "../../../utils/ArchiveEmbedPolicy.js";
import { type Downloadable, type Post } from "../../../entities";
import { Badge, Card, Stack } from "react-bootstrap";
import MediaGrid from "./MediaGrid";
import path from "path";
import { useMemo } from "react";
import { Link, useLocation } from "react-router";
import MediaImage from "./MediaImage";
import LightGallery from "lightgallery/react";
import "lightgallery/css/lightgallery.css";
import "lightgallery/css/lg-zoom.css";
import "lightgallery/css/lg-thumbnail.css";
import "lightgallery/css/lg-video.css";
import lgThumbnail from 'lightgallery/plugins/thumbnail';
import lgZoom from 'lightgallery/plugins/zoom';
import lgVideo from 'lightgallery/plugins/video';
import FadeContent from "./FadeContent";
import { getCampaignBaseUrl, getContentUrl } from "../utils/Misc";

interface PostCardProps {
  post: Post;
  showCampaign?: boolean;
  useShowMore?: boolean;
  contextQS?: string;
}

function PostCard(props: PostCardProps) {
  const { post, showCampaign = false, useShowMore = false, contextQS } = props;
  const location = useLocation();

  const localVideo = [
    post.video,
    post.videoPreview
  ].find(video =>
    video?.downloaded?.path &&
    video.downloaded.mimeType?.startsWith('video/')
  );

  const mediaItems: Downloadable<any> = [];
  if (localVideo) {
    // Downloaded video uses the native browser player.
    // Preserve any accompanying image gallery.
    mediaItems.push(...post.images);
  }
  else if (post.video) {
    mediaItems.push(post.video);
  }
  else if (post.embed) {
    mediaItems.push(post.embed);
  }
  else if (post.videoPreview) {
    mediaItems.push(post.videoPreview);
  }
  else if (post.images.length > 0) {
    mediaItems.push(...post.images);
  }
  else if (post.coverImage?.downloaded?.path) {
    mediaItems.push(post.coverImage);
  }
  else if (post.thumbnail?.downloaded?.path) {
    mediaItems.push(post.thumbnail);
  }

  const attachments = useMemo(() => {
    const links = post.attachments.reduce<{title: string; url: string}[]>((result, att) => {
      if (att.downloaded?.path) {
        const title = att.filename || path.parse(att.downloaded.path).base;
        result.push({
          title,
          url: `/media/${att.id}`
        });
      }
      return result;
    }, []);
    if (links.length > 0) {
      return (
        <div>
          <p>Attachments:</p>
          <ul>
            {
              links.map(({title, url}) => (
                <li key={url}>
                  <a href={url}>{title}</a>
                </li>
              ))
            }
          </ul>
        </div>
      )
    }
  }, [post]);

  const audio = useMemo(() => {
    const audio =
      post.audio?.downloaded?.path ? post.audio
      : post.audioPreview?.downloaded?.path ? post.audioPreview
      : null;
    if (!audio) {
      return null;
    }
    return (
      <div className="my-4">
        <audio controls className="w-100 rounded">
          <source src={`/media/${audio.id}`} type={audio.downloaded?.mimeType || ''} />
          Your browser does not support the audio element.
        </audio>
      </div>
    )
  }, [post]);

  const titleEl = useMemo(() => {
    const url = new URL(getContentUrl(post), window.location.href);
    if (contextQS) {
      url.search = contextQS;
    }
    if (location.pathname === url.pathname) {
      return post.title;
    }
    return (
      <Link to={url.toString()}>{post.title}</Link>
    )
  }, [post, location, contextQS]);

  // Archived embed HTML is untrusted.
  // Render passive metadata instead of remote frames.
  const externalEmbed = useMemo(() => {
    const presentation =
      getArchiveEmbedPresentation(post.embed);

    if (!presentation) {
      return null;
    }

    const { provider, externalURL } = presentation;

    return (
      <div className="post-card__external-embed-wrapper">
        <div className="post-card__external-embed">
          <span
            className="material-icons-outlined post-card__external-embed-icon"
            aria-hidden="true"
          >
            video_library
          </span>

          <div className="fw-semibold">
            External content not stored locally
          </div>

          <div className="text-body-secondary">
            Provider: {provider}
          </div>

          <div className="post-card__external-embed-caption">
            External content is not loaded automatically.
          </div>

          {
            externalURL ? (
              <a
                href={externalURL}
                target="_blank"
                rel="noopener noreferrer"
                className="post-card__external-embed-link"
              >
                Open on {provider}
              </a>
            ) : (
              <div className="post-card__external-embed-caption">
                No approved external link is available.
              </div>
            )
          }
        </div>
      </div>
    );
  }, [post.embed]);

  const inlineMediaRegex = /class=".*?\s*?lightgallery-item.*?\s*?"/gm;
  const hasInlineMedia = inlineMediaRegex.test(post.content || '');
  const hasGallery = mediaItems.length > 0 || hasInlineMedia;

  const tagsEl = post.tags && post.tags.length > 0 && post.campaign && (
    <Stack direction="horizontal" gap={2} className="mb-3 flex-wrap">
      {post.tags.map((tag) => {
        const tagUrl = new URL(`${getCampaignBaseUrl(post.campaign!)}/posts`, window.location.href);
        tagUrl.searchParams.set('filter_tag_id', tag.id);
        return (
          <Badge key={tag.id} bg="secondary">
            <Link to={tagUrl.toString()} style={{color: 'inherit'}}>
              {tag.value}
            </Link>
          </Badge>
        )
      })}
    </Stack>
  );

  let body = (
    <Stack>
      {tagsEl}
      <Stack direction="horizontal" className="mb-3 justify-content-between gap-4">
        <Card.Title className="m-0">{titleEl}</Card.Title>
        {
          !post.isViewable ? (
            <span className="material-icons text-body-secondary">lock</span>
          ) : null
        }
      </Stack>
      <Stack direction="horizontal" className="mb-3 text-body-secondary" gap={4}>
        {
          post.publishedAt ? (
            <span>
              {new Date(post.publishedAt).toLocaleString()}
            </span>
          ) : null
        }
        {
          post.commentCount > 0 ? (
            <Stack direction="horizontal" gap={2}>
              <span className="material-icons" style={{ fontSize: '1.2em' }}>comment</span>
              <span>{post.commentCount}</span>
            </Stack>
          ) : null
        }
      </Stack>
      { audio }
      <Card.Text className="post-card__content" dangerouslySetInnerHTML={{__html: post.content || ''}} />
      { attachments }
    </Stack>
  );

  if (useShowMore) {
    body = (
      <FadeContent>
        {body}
      </FadeContent>
    );
  }

  const contents = (
    <Card className="post-card">
      {
        showCampaign && post.campaign && post.campaign.name ? (
          <Card.Header>
            <Stack direction="horizontal" gap={3}>
              <MediaImage
                mediaId={`campaign:${post.campaign.id}:avatar`}
                className="rounded"
                style={{ width: '2.5em', height: '2.5em', objectFit: 'cover'}} />
              <span>
                <Link to={getCampaignBaseUrl(post.campaign)}
                  className="text-body"
                >
                  {post.campaign.name}
                </Link>
              </span>
            </Stack>
          </Card.Header>
        ) : null
      }
      {localVideo && (
        <div className="post-card__local-video">
          <video
            controls
            playsInline
            preload="metadata"
            className="w-100 rounded"
            style={{
              maxHeight: '70vh',
              backgroundColor: '#000'
            }}
            poster={
              localVideo.downloaded?.thumbnail?.path
                ? `/media/${localVideo.id}?t=1`
                : undefined
            }
          >
            <source
              src={`/media/${localVideo.id}`}
              type={localVideo.downloaded?.mimeType || ''}
            />
            Your browser does not support video playback.
          </video>
        </div>
      )}
      <MediaGrid items={mediaItems} title={post.title || ''} noGallery />
      { externalEmbed }
      <Card.Body>
        {body}
      </Card.Body>
    </Card>
  );

  if (!hasGallery) {
    return contents;
  }
  
  return (
    <LightGallery
      speed={500}
      plugins={[lgThumbnail, lgZoom, lgVideo]}
      selector=".lightgallery-item"
    >
      {contents}
    </LightGallery>
  )
}

export default PostCard;
