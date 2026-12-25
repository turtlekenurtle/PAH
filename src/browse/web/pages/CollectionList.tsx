import WebUtils from '../../../utils/WebUtils';
import "../assets/styles/CollectionList.scss";
import { useCallback, useEffect, useReducer, useState } from "react";
import copy from 'fast-copy';
import deepEqual from "deep-equal";
import { useAPI } from "../contexts/APIProvider";
import { type CollectionList, type CollectionListSortBy } from "../../types/Content";
import { Container, Row, Col, Form, Alert } from "react-bootstrap";
import CollectionCard from "../components/CollectionCard";
import ShowingText from "../components/ShowingText";
import PageNav from "../components/PageNav";
import { useOutletContext, useSearchParams } from "react-router";
import { useScroll } from "../contexts/MainContentScrollProvider";
import { type BrowseSettings } from "../../types/Settings";
import { useBrowseSettings } from "../contexts/BrowseSettingsProvider";
import SearchInputBox from "../components/SearchInputBox";
import { type CampaignLayoutOutletContext } from "../layouts/CampaignLayout";

interface ViewParams {
  search: string;
  sortBy: CollectionListSortBy;
  page: number | null;
  itemsPerPage: number;
}

type ViewParamsValue = {
  [T in keyof ViewParams]?: ViewParams[T];
};

function getInitialViewParams(settings: BrowseSettings): ViewParams {
  return {
    search: '',
    sortBy: 'last_updated',
    page: null,
    itemsPerPage: settings.listItemsPerPage
  };
}

const viewParamsReducer = (
  currentParams: ViewParams,
  values: ViewParamsValue
) => {
  const newParams = copy(currentParams);
  if (values.search !== undefined) {
    newParams.search = values.search;
  }
  if (values.sortBy !== undefined) {
    newParams.sortBy = values.sortBy;
  }
  if (values.page !== undefined) {
    newParams.page = values.page;
  }
  if (values.itemsPerPage !== undefined) {
    newParams.itemsPerPage = values.itemsPerPage;
  }
  return deepEqual(newParams, currentParams) ? currentParams : newParams;
};

function CollectionList() {
  const { api } = useAPI();
  const { settings } = useBrowseSettings();
  const { scrollTo } = useScroll();
  const [viewParams, setViewParams] = useReducer(viewParamsReducer, getInitialViewParams(settings));
  const [list, setList] = useState<CollectionList | null>(null);
  const [searchError, setSearchError] =
    useState<string | null>(null);
  const [searchParams, setSearchParams] = useSearchParams();
  const { campaign } = useOutletContext<CampaignLayoutOutletContext>();

  const search = useCallback((value: string) => {
    setViewParams({
      search: value,
      page: 1
    });

    setSearchParams(previous => {
      const params = new URLSearchParams(previous);
      params.set('p', '1');
      return params;
    });
  }, [setSearchParams]);

  useEffect(() => {
    const { sortBy, page } = viewParams;
    if (!campaign || sortBy === null || page === null) {
      return;
    }
    const abortController = new AbortController();

    setSearchError(null);
    setList(null);

    void (async () => {
      try {
        const _list = await api.getCollectionList({
          ...viewParams,
          campaign: campaign.id,
          sortBy,
          page
        });

        if (!abortController.signal.aborted) {
          setList(_list);
        }
      }
      catch (error: unknown) {
        if (!abortController.signal.aborted) {
          setList(null);
          setSearchError(
            error instanceof Error
              ? error.message
              : 'Unable to load collections.'
          );
        }
      }
    })();

    return () => abortController.abort();
  }, [api, campaign, viewParams]);

  useEffect(() => {
    const page = WebUtils.getBrowserPage(
      searchParams,
      settings.listItemsPerPage
    );
    setViewParams({ page });
    scrollTo(0, 0);
  }, [searchParams, scrollTo, settings.listItemsPerPage]);

  useEffect(() => {
    setViewParams({
      itemsPerPage: settings.listItemsPerPage
    })
  }, [settings.listItemsPerPage]);

  const gotoPage = (page: number, replaceState = false) => {
    setSearchParams((prev) => {
      const params = new URLSearchParams(prev);
      params.set('p', String(page));
      return params;
    }, { replace: replaceState });
  }

  useEffect(() => {
    if (list && list.collections.length === 0 && list.total > 0) {
      // Most likely page is out of range. If so go to the first page.
      gotoPage(1, true);
    }
  }, [list, gotoPage]);

  const subject = {
    singular: 'collection',
    plural: 'collections'
  };
  if (viewParams.search) {
    const w = ` with "${viewParams.search}"`;
    subject.singular += w;
    subject.plural += w;
  }

  return (
    <Container fluid>
      <Row className="g-0 justify-content-center">
        <Col md={10} sm={12} className={`collection-list mw-${settings.maxContentWidth.toLowerCase()}`}>
          <Container fluid className="p-0">
            <Row className="mb-3 g-0 justify-content-center align-items-center">
              <Col className="w-auto flex-fill">
                <SearchInputBox
                  placeholder="Search collections"
                  onConfirm={search}
                />
              </Col>
            </Row>
            <Row className="mb-2 g-0 justify-content-center align-items-center">
              <Col className="w-auto flex-fill">
                { list && viewParams.page && <ShowingText
                  total={list.total}
                  page={viewParams.page}
                  itemsPerPage={viewParams.itemsPerPage}
                  subject={subject} /> }
              </Col>
              <Col className="w-auto d-flex justify-content-end">
                <Form.Select
                  size="sm"
                  className="w-auto"
                  value={viewParams.sortBy}
                  onChange={(e) => setViewParams({ sortBy: e.currentTarget.value as any })}
                >
                  <option value="a-z">A-Z</option>
                  <option value="z-a">Z-A</option>
                  <option value="last_created">Last created</option>
                  <option value="last_updated">Last updated</option>
                </Form.Select>
              </Col>
            </Row>
          </Container>
          {searchError && (
            <Alert variant="warning" role="alert">
              {searchError}
            </Alert>
          )}
          <div className="mb-4">
            {
              list?.collections.map((collection) => (
                <CollectionCard
                  key={collection.id}
                  collection={collection}
                />
              ))
            }
          </div>
          {list && (
            <PageNav
              totalItems={list.total}
              itemsPerPage={viewParams.itemsPerPage}
              onChange={gotoPage}
            />
          )}
        </Col>
      </Row>
    </Container>
  )
}
export default CollectionList;
