export type DownloadJobState =
  | 'queued'
  | 'running'
  | 'cancelling'
  | 'completed'
  | 'failed'
  | 'cancelled';

export interface DownloadJob {
  id: string;
  target: string;
  state: DownloadJobState;
  progress: number | null;
  message: string;
  retrieval: 'unverified' | 'retrieved' | 'up_to_date' | 'preview_only' | 'inaccessible' | 'partial' | 'metadata_only' | 'failed' | 'credentialed_attempt' | 'preview';
  filesDiscovered: number;
  filesCompleted: number;
  filesFailed: number;
  filesSkipped: number;
  newlyDownloadedBytes: number | null;
  existingVerifiedBytes: number | null;
  networkTransferredBytes: number | null;
  newlyCompletedFiles: number | null;
  existingVerifiedFiles: number | null;
  mediaCounters: DownloadJobMediaCounters | null;
  completedBytes: number;
  elapsedMs: number;
  transferRateBytesPerSecond: number | null;
  averageBytesPerSecond: number | null;
  jobWideAverageBytesPerSecond: number | null;
  estimatedRemainingSeconds: number | null;
  attempt: number;
  createdAt: string;
  updatedAt: string;
}

export interface DownloadJobMediaCounters {
  galleryImages: number;
  attachments: number;
  videos: number;
  audio: number;
  thumbnails: number;
  campaignAssets: number;
  metadataRecords: number;
}

export interface AccountConnectionStatus {
  state: 'not_connected' | 'verifying' | 'connected' | 'expired' | 'insufficient_permissions' | 'unavailable';
  checkedAt: string | null;
  expiresAt: string | null;
}

export interface PatreonOAuthStatus {
  state: 'not_configured' | 'not_connected' | 'authorization_pending' | 'connected' | 'denied' | 'expired' | 'insufficient_permissions' | 'unavailable';
  checkedAt: string | null;
  expiresAt: string | null;
  membershipVerified: boolean;
  membershipCount: number | null;
  activeMembershipCount: number | null;
  contentAccess: 'unsupported';
  diagnosticCode: 'none' | 'invalid_client_configuration' | 'state_invalid' | 'state_expired' | 'authorization_denied' | 'authorization_code_missing' | 'token_exchange_rejected' | 'redirect_uri_mismatch' | 'access_token_missing' | 'access_token_invalid' | 'token_type_missing' | 'token_type_invalid' | 'refresh_token_invalid' | 'expires_in_invalid' | 'scope_invalid' | 'scopes_insufficient' | 'identity_request_rejected' | 'response_structure_invalid' | 'membership_data_absent' | 'membership_parse_failed' | 'network_failure' | 'dns_failure' | 'request_timeout' | 'token_expired';
  diagnosticStage: 'configuration' | 'state' | 'authorization' | 'token_exchange' | 'token_validation' | 'identity' | 'membership' | 'complete';
  httpStatus: number | null;
  tokenResponseShape: {
    access_token: { present: boolean; type: 'absent' | 'string' | 'number' | 'boolean' | 'null' | 'array' | 'object'; outcome: 'not_checked' | 'accepted' | 'optional_absent' | 'assumed_requested' | 'missing' | 'invalid' };
    refresh_token: { present: boolean; type: 'absent' | 'string' | 'number' | 'boolean' | 'null' | 'array' | 'object'; outcome: 'not_checked' | 'accepted' | 'optional_absent' | 'assumed_requested' | 'missing' | 'invalid' };
    token_type: { present: boolean; type: 'absent' | 'string' | 'number' | 'boolean' | 'null' | 'array' | 'object'; outcome: 'not_checked' | 'accepted' | 'optional_absent' | 'assumed_requested' | 'missing' | 'invalid' };
    expires_in: { present: boolean; type: 'absent' | 'string' | 'number' | 'boolean' | 'null' | 'array' | 'object'; outcome: 'not_checked' | 'accepted' | 'optional_absent' | 'assumed_requested' | 'missing' | 'invalid' };
    scope: { present: boolean; type: 'absent' | 'string' | 'number' | 'boolean' | 'null' | 'array' | 'object'; outcome: 'not_checked' | 'accepted' | 'optional_absent' | 'assumed_requested' | 'missing' | 'invalid' };
  } | null;
}
