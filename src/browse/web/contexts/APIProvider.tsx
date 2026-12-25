import { createContext, useContext } from 'react';
import { type CampaignList, type CampaignListSortBy, type CampaignWithCounts } from '../../types/Campaign';
import { type ContentType, type ContentList, type PostWithComments, type CollectionListSortBy, type CollectionList, type PostTagList } from '../../types/Content';
import { type Campaign, type Product } from '../../../entities';
import { type BrowseSettings, type BrowseSettingOptions as BrowseSettingOptions } from '../../types/Settings';
import { type Filter, type FilterSearchParams, type FilterData, type MediaFilterSearchParams, type PostFilterSearchParams } from '../../types/Filter';
import { type MediaList } from '../../types/Media';
import { type Collection } from '../../../entities/Post';
import { type AccountConnectionStatus, type DownloadJob, type PatreonOAuthStatus } from '../../types/DownloadJob';

interface APIProviderProps {
  children: React.ReactNode;
}

export interface APIContextValue {
  api: API;
}


async function readArchiveResponse<T>(
  response: Response
): Promise<T> {
  if (!response.ok) {
    if (response.status === 400) {
      throw new Error(
        'Invalid search or request parameters. ' +
        'Please review your search and try again.'
      );
    }

    throw new Error(
      'Unable to load archive content. Please try again.'
    );
  }

  return await response.json() as T;
}

class API {

  async getAccountStatus(): Promise<AccountConnectionStatus> {
    const response = await fetch('/api/account');
    return await readArchiveResponse(response);
  }

  async connectAccount(): Promise<AccountConnectionStatus> {
    const response = await fetch('/api/account/connect', {
      method: 'POST'
    });
    return await readArchiveResponse(response);
  }

  async getPatreonOAuthStatus(): Promise<PatreonOAuthStatus> {
    const response = await fetch('/api/patreon-oauth/status');
    return await readArchiveResponse(response);
  }

  async getDownloadJobs(): Promise<DownloadJob[]> {
    const response = await fetch('/api/download-jobs');
    const result = await readArchiveResponse<{ jobs: DownloadJob[] }>(response);
    return result.jobs;
  }

  async getDownloadStorageUsage(): Promise<number> {
    const response = await fetch('/api/download-jobs/storage');
    const result = await readArchiveResponse<{ bytes: number }>(response);
    return result.bytes;
  }

  async submitDownload(target: string): Promise<DownloadJob> {
    const response = await fetch('/api/download-jobs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ target })
    });
    const result = await readArchiveResponse<{ job: DownloadJob }>(response);
    return result.job;
  }

  async createMemberImport(metadata: {
    creator: string; creatorURL?: string; postURL: string; title: string; filename: string;
  }): Promise<{ id: string; maxBytes: number }> {
    const response = await fetch('/api/member-imports', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(metadata)
    });
    return await readArchiveResponse<{ id: string; maxBytes: number }>(response);
  }

  async uploadMemberImport(id: string, file: File) {
    const response = await fetch(`/api/member-imports/${encodeURIComponent(id)}/file`, {
      method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: file
    });
    return await readArchiveResponse<{ duplicate: boolean; contentId: string; filename: string }>(response);
  }

  async cancelDownload(id: string): Promise<DownloadJob> {
    const response = await fetch(`/api/download-jobs/${encodeURIComponent(id)}/cancel`, {
      method: 'POST'
    });
    const result = await readArchiveResponse<{ job: DownloadJob }>(response);
    return result.job;
  }

  async retryDownload(id: string): Promise<DownloadJob> {
    const response = await fetch(`/api/download-jobs/${encodeURIComponent(id)}/retry`, { method: 'POST' });
    const result = await readArchiveResponse<{ job: DownloadJob }>(response);
    return result.job;
  }

  async getCampaignList(params: {
    sortBy?: CampaignListSortBy;
    page?: number;
    itemsPerPage: number;
  }): Promise<CampaignList> {
    const urlObj = new URL('/api/campaigns', window.location.href);
    if (params.sortBy) {
      urlObj.searchParams.append('sort_by', params.sortBy);
    }
    this.#setPaginationParams(urlObj, params);
    const result = await fetch(urlObj.toString());
    return await result.json();
  }

  async getContentList<T extends ContentType>(params: {
    campaign: Campaign;
    type?: ContentType;
    collectionId?: string | null,
    filter: Filter<PostFilterSearchParams>,
    page?: number;
    itemsPerPage: number;
  }): Promise<ContentList<T>> {
    const { campaign, filter } = params;
    const contentType =
      params.type === 'post' ? 'posts'
      : params.type === 'product' ? 'products'
      : 'content';
    const urlObj = new URL(`/api/campaigns/${campaign.id}/${contentType}`, window.location.href);
    if (params.collectionId) {
      urlObj.searchParams.set('collection_id', params.collectionId);
    }
    this.#setFilterParams(urlObj, filter);
    this.#setPaginationParams(urlObj, params);
    const result = await fetch(urlObj.toString());
    return await readArchiveResponse(result);
  }

  async getCampaign(params: {
    id: string;
    vanity?: never;
    withCounts?: true;
  } | {
    id?: never;
    vanity: string;
    withCounts?: true;
  }): Promise<CampaignWithCounts>
  async getCampaign(params: {
    id: string;
    vanity?: never;
    withCounts?: false;
  } | {
    id?: never;
    vanity: string;
    withCounts?: false;
  }): Promise<Campaign>
  async getCampaign(params: {
    id: string;
    vanity?: never;
    withCounts?: boolean;
  } | {
    id?: never;
    vanity: string;
    withCounts?: boolean;
  }): Promise<Campaign | CampaignWithCounts>
  async getCampaign(params: {
    id: string;
    vanity?: never;
    withCounts?: boolean;
  } | {
    id?: never;
    vanity: string;
    withCounts?: boolean;
  }) {
    const { withCounts = false } = params;
    let urlObj;
    if (params.id !== undefined) {
      urlObj = new URL(`/api/campaigns/${params.id}`, window.location.href);
    }
    else {
      urlObj = new URL(`/api/campaigns/${encodeURIComponent(params.vanity)}`, window.location.href);
      urlObj.searchParams.append('by_vanity', 'true');
    }
    urlObj.searchParams.append('with_counts', withCounts ? 'true' : 'false' );
    const result = await fetch(urlObj.toString());
    return await result.json();
  }

  async getContentFilterOptions(
    campaign: Campaign | string,
    contentType: ContentType
  ): Promise<FilterData<PostFilterSearchParams>> {
    const campaignId = typeof campaign === 'string' ? campaign : campaign.id;
    const ct = contentType === 'post' ? 'posts' : 'products';
    const urlObj = new URL(`/api/campaigns/${campaignId}/${ct}/filter_options`, window.location.href);
    const result = await fetch(urlObj.toString());
    return await result.json();
  }

  async getPost(id: string, contextQS = ''): Promise<{ post: PostWithComments; previous: PostWithComments | null; next: PostWithComments | null; }> {
    const urlObj = new URL(`/api/posts/${id}`, window.location.href);
    if (contextQS) {
      urlObj.search = contextQS;
    }
    const result = await fetch(urlObj.toString());
    return await readArchiveResponse(result);
  }

  async getProduct(id: string): Promise<Product | null> {
    const urlObj = new URL(`/api/products/${id}`, window.location.href);
    const result = await fetch(urlObj.toString());
    return await result.json();
  }

  async getCollection(id: string): Promise<{ collection: Collection; campaignId: string; }> {
    const urlObj = new URL(`/api/collections/${id}`, window.location.href);
    const result = await fetch(urlObj.toString());
    return await result.json();
  }

  async getCollectionList(params: {
    campaign: Campaign | string;
    search?: string;
    sortBy?: CollectionListSortBy;
    page?: number;
    itemsPerPage: number;
  }): Promise<CollectionList> {
    const { campaign, search, sortBy } = params;
    const campaignId = typeof campaign === 'string' ? campaign : campaign.id;
    const urlObj = new URL(`/api/campaigns/${campaignId}/collections`, window.location.href);
    if (search) {
      urlObj.searchParams.append('search', search);
    }
    if (sortBy) {
      urlObj.searchParams.append('sort_by', sortBy);
    }
    this.#setPaginationParams(urlObj, params);
    const result = await fetch(urlObj.toString());
    return await readArchiveResponse(result);
  }

  async getPostTagList(params: {
    campaign: Campaign | string;
  }): Promise<PostTagList> {
    const { campaign } = params;
    const campaignId = typeof campaign === 'string' ? campaign : campaign.id;
    const urlObj = new URL(`/api/campaigns/${campaignId}/post_tags`, window.location.href);
    const result = await fetch(urlObj.toString());
    return await result.json();
  }

  async getBrowseSettings(): Promise<BrowseSettings> {
    const urlObj = new URL(`/api/settings/browse`, window.location.href);
    const result = await fetch(urlObj.toString());
    return await result.json();
  }

  async getBrowseSettingOptions(): Promise<BrowseSettingOptions> {
    const urlObj = new URL(`/api/settings/browse/options`, window.location.href);
    const result = await fetch(urlObj.toString());
    return await result.json();
  }

  async getMediaList<T extends ContentType>(params: {
    campaign: Campaign;
    filter: Filter<MediaFilterSearchParams>,
    page?: number;
    itemsPerPage: number;
  }): Promise<MediaList<T>> {
    const { campaign, filter } = params;
    const urlObj = new URL(`/api/campaigns/${campaign.id}/media`, window.location.href);
    this.#setFilterParams(urlObj, filter);
    this.#setPaginationParams(urlObj, params);
    const result = await fetch(urlObj.toString());
    return await result.json();
  }

  async getMediaFilterOptions(
    campaign: Campaign | string
  ): Promise<FilterData<MediaFilterSearchParams>> {
    const campaignId = typeof campaign === 'string' ? campaign : campaign.id;
    const urlObj = new URL(`/api/campaigns/${campaignId}/media/filter_options`, window.location.href);
    const result = await fetch(urlObj.toString());
    return await result.json();
  }

  async saveBrowseSettings(settings: BrowseSettings) {
    const response = await fetch("/api/settings/browse", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(settings),
    });

    if (!response.ok) {
      throw new Error('Unable to save browse settings');
    }

    return response;
  }

  #setPaginationParams(
    url: URL,
    params: {
      page?: number;
      itemsPerPage: number;
    }
  ) {
    if (params.page) {
      url.searchParams.append('p', String(params.page));
    }
    url.searchParams.append('n', String(params.itemsPerPage));
  }

  #setFilterParams<S extends FilterSearchParams>(url: URL, filter: Filter<S>) {
    filter.options.forEach(({searchParam: param, value}) => {
      if (value === null) {
        url.searchParams.delete(param);
      }
      else {
        url.searchParams.append(param, value);
      }
    });
  }
}

const APIContext = createContext({} as APIContextValue);

function APIProvider(props: APIProviderProps) {
  const { children } = props;

  return (
    <APIContext.Provider value={{ api: new API() }}>
      {children}
    </APIContext.Provider>
  );
};

const useAPI = () => useContext(APIContext);

export { useAPI, APIProvider };
