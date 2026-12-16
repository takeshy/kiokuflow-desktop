import {
  createContext,
  forwardRef,
  useContext,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import {
  getDocument,
  GlobalWorkerOptions,
  type PDFDocumentProxy,
  PDFDataRangeTransport,
  version,
} from "pdfjs-dist";
import { registerWorkspacePdf } from "../llm/openPdfOutline";
import { PdfPageWindow } from "./pdfPageWindow";
import type { FileRef } from "../lib/fileRef";
import { PdfReadingPosition } from "../lib/pdfReadingPosition";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { useI18n } from "../i18n/context";
import { hasPdfHeader, pdfByteSource } from "../lib/pdfBytes";
import {
  buildTextIndex,
  clearHighlight,
  findTextMatches,
  findTextMatchStarts,
  normalizeAnchorText,
  setHighlight,
} from "../lib/textAnchor";

GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export const PdfFileKeyContext = createContext<(file: FileRef) => string>(
  file => file.scope + ":" + file.path,
);

export interface PdfViewerHandle {
  scrollToPage: (page: number) => Promise<HTMLElement | null>;
  getTextLayer: (page: number) => HTMLElement | null;
  getScrollContainer: () => HTMLElement | null;
  getPageCount: () => number;
  getCurrentPage: () => number;
  search: (query: string) => Promise<number[]>;
  showSearchMatch: (
    query: string,
    pages: number[],
    index: number,
  ) => Promise<void>;
  clearSearch: () => void;
}

const CHUNK_SIZE = 256 * 1024;
const assetBase = `${import.meta.env.BASE_URL}pdfjs/${version}/`;

function documentSource(source: ReturnType<typeof pdfByteSource>) {
  if (source.length <= CHUNK_SIZE) return { data: source.read(0, source.length) };
  const range = new PDFDataRangeTransport(source.length, source.read(0, CHUNK_SIZE));
  range.requestDataRange = (begin, end) => range.onDataRange(begin, source.read(begin, end));
  return { range, rangeChunkSize: CHUNK_SIZE, disableAutoFetch: true, disableStream: true };
}

interface SearchMatch {
  page: number;
  query: string;
  occurrence: number;
  highlight?: Highlight;
}

function highlightMatch(layer: HTMLElement, match: SearchMatch) {
  const ranges = findTextMatches(buildTextIndex(layer), match.query);
  const current = ranges[match.occurrence];
  setHighlight(window, "mdwys-search", ranges);
  setHighlight(window, "mdwys-search-current", current ? [current] : []);
  match.highlight = window.CSS?.highlights?.get("mdwys-search-current");
  return current;
}

export const PdfViewer = forwardRef<PdfViewerHandle, {
  content: string;
  title: string;
  workspacePath?: string;
  readingFile?: FileRef;
  legacyPosition?: { storageKey: string; key: string };
  scalePercent: number;
  onTextLayerRendered?: (page: number, root: HTMLElement) => void;
  onPagesReady?: (root: HTMLElement) => void;
  onCurrentPageChange?: (page: number) => void;
  onLoadError?: () => void;
}>(
  function PdfViewer(
    {
      content,
      title,
      workspacePath,
      readingFile,
      legacyPosition,
      scalePercent,
      onTextLayerRendered,
      onPagesReady,
      onCurrentPageChange,
      onLoadError,
    },
    ref,
  ) {
    const { t: tr } = useI18n();
    const fileKey = useContext(PdfFileKeyContext);
    const legacyStorageKey = legacyPosition?.storageKey;
    const legacyKey = legacyPosition?.key;
    const readingKey = readingFile ? fileKey(readingFile) : legacyKey;
    const containerRef = useRef<HTMLDivElement | null>(null);
    const windowRef = useRef<PdfPageWindow | null>(null);
    const docRef = useRef<PDFDocumentProxy | null>(null);
    const currentPageRef = useRef(1);
    const searchVersionRef = useRef(0);
    const searchMatchRef = useRef<SearchMatch | null>(null);
    const [pageCount, setPageCount] = useState(0);
    const [currentPage, setCurrentPage] = useState(1);
    const [error, setError] = useState("");

    const onTextLayerRenderedRef = useRef(onTextLayerRendered);
    onTextLayerRenderedRef.current = onTextLayerRendered;
    const onPagesReadyRef = useRef(onPagesReady);
    onPagesReadyRef.current = onPagesReady;
    const onCurrentPageChangeRef = useRef(onCurrentPageChange);
    onCurrentPageChangeRef.current = onCurrentPageChange;
    const onLoadErrorRef = useRef(onLoadError);
    onLoadErrorRef.current = onLoadError;
    const scalePercentRef = useRef(scalePercent);
    scalePercentRef.current = scalePercent;

    useEffect(() => {
      const container = containerRef.current;
      setError("");
      setPageCount(0);
      setCurrentPage(1);
      currentPageRef.current = 1;
      if (!content || !container) return;
      let cancelled = false;
      let unregister: (() => void) | undefined;
      let task: ReturnType<typeof getDocument> | undefined;

      void (async () => {
        try {
          // Allow Strict Mode to cancel its probe before starting a worker.
          await new Promise(resolve => setTimeout(resolve, 0));
          if (cancelled) return;
          const source = pdfByteSource(content);
          if (!hasPdfHeader(source.read(0, Math.min(1029, source.length)))) {
            throw new Error("Missing PDF signature");
          }
          for (let attempt = 0; ; attempt++) {
            try {
              task = getDocument({
                ...documentSource(source),
                cMapUrl: `${assetBase}cmaps/`,
                cMapPacked: true,
                standardFontDataUrl: `${assetBase}standard_fonts/`,
                wasmUrl: `${assetBase}wasm/`,
              });
              const doc = await task.promise;
              if (cancelled) return;
              const page = await doc.getPage(1);
              if (cancelled) return;
              docRef.current = doc;
              const reading = readingKey
                ? new PdfReadingPosition(readingKey, JSON.stringify([doc.fingerprints, source.length]))
                : undefined;
              const legacy = legacyStorageKey && legacyKey
                ? { storageKey: legacyStorageKey, key: legacyKey }
                : undefined;
              const pages = new PdfPageWindow(container, doc, page.getViewport({ scale: 1 }), scalePercentRef.current,
                (number, layer) => {
                  const match = searchMatchRef.current;
                  // Rebuild ranges after remounting a page, while this
                  // widget still owns the window's active search highlight.
                  if (match?.page === number && match.highlight &&
                    match.highlight === window.CSS?.highlights?.get("mdwys-search-current")) {
                    highlightMatch(layer, match);
                  }
                  onTextLayerRenderedRef.current?.(number, layer);
                },
                number => {
                  currentPageRef.current = number;
                  setCurrentPage(number);
                  onCurrentPageChangeRef.current?.(number);
                }, reading, reading?.restore(doc.numPages, legacy));
              windowRef.current = pages;
              if (workspacePath) unregister = registerWorkspacePdf(workspacePath, doc);
              setPageCount(doc.numPages);
              onPagesReadyRef.current?.(container);
              return;
            } catch (error) {
              if (cancelled) return;
              await task?.destroy();
              if (attempt > 0) throw error;
              await new Promise(resolve => setTimeout(resolve, 300));
              if (cancelled) return;
            }
          }
        } catch (error) {
          if (cancelled) return;
          console.warn("Could not load PDF.", error);
          setError(tr("pdf.openFailed"));
          onLoadErrorRef.current?.();
        }
      })();
      return () => {
        cancelled = true;
        unregister?.();
        searchVersionRef.current++;
        searchMatchRef.current = null;
        windowRef.current?.destroy();
        windowRef.current = null;
        docRef.current = null;
        void task?.destroy().catch(() => undefined);
      };
    }, [content, workspacePath, readingKey, legacyStorageKey, legacyKey]);

    useEffect(() => { windowRef.current?.setZoom(scalePercent); }, [scalePercent]);

    const scrollToPage = useCallback(async (page: number) => windowRef.current?.goTo(page) ?? null, []);

    const search = useCallback(async (query: string) => {
      const version = ++searchVersionRef.current;
      const needle = normalizeAnchorText(query);
      if (!needle) return [];
      for (let attempt = 0; attempt < 100 && !docRef.current; attempt += 1) {
        if (version !== searchVersionRef.current) return [];
        await new Promise((resolve) => window.setTimeout(resolve, 20));
      }
      const doc = docRef.current;
      if (!doc) return [];
      const pages: number[] = [];
      try {
        for (let pageNumber = 1; pageNumber <= doc.numPages; pageNumber += 1) {
          if (version !== searchVersionRef.current) return [];
          const page = await doc.getPage(pageNumber);
          const content = await page.getTextContent();
          if (!windowRef.current?.hasPage(pageNumber)) page.cleanup();
          const text = content.items.map((item) => "str" in item ? item.str : "")
            .join(" ");
          findTextMatchStarts(normalizeAnchorText(text), needle).forEach(() =>
            pages.push(pageNumber)
          );
        }
      } catch (error) {
        if (doc !== docRef.current || version !== searchVersionRef.current) return [];
        throw error;
      }
      return version === searchVersionRef.current ? pages : [];
    }, []);

    const clearSearch = useCallback(() => {
      searchMatchRef.current = null;
      searchVersionRef.current++;
      clearHighlight(window, "mdwys-search");
      clearHighlight(window, "mdwys-search-current");
    }, []);

    const showSearchMatch = useCallback(
      async (query: string, pages: number[], index: number) => {
        clearSearch();
        const version = searchVersionRef.current;
        const pageNumber = pages[index];
        if (!pageNumber) return;
        const layer = await scrollToPage(pageNumber);
        if (!layer || version !== searchVersionRef.current) return;
        const occurrence =
          pages.slice(0, index).filter((page) => page === pageNumber).length;
        const match = { query, page: pageNumber, occurrence };
        searchMatchRef.current = match;
        const current = highlightMatch(layer, match);
        if (current) {
          current.startContainer.parentElement?.scrollIntoView({
            block: "center",
            behavior: "smooth",
          });
        }
      },
      [clearSearch, scrollToPage],
    );

    useImperativeHandle(ref, () => ({
      scrollToPage,
      getTextLayer: page => windowRef.current?.getTextLayer(page) ?? null,
      getScrollContainer: () => containerRef.current,
      getPageCount: () => pageCount,
      getCurrentPage: () => currentPageRef.current,
      search,
      showSearchMatch,
      clearSearch,
    }), [clearSearch, scrollToPage, pageCount, search, showSearchMatch]);

    const pageLabel = useMemo(
      () => (pageCount ? `${currentPage} / ${pageCount}` : ""),
      [currentPage, pageCount],
    );

    if (!content) {
      return <div className="dashboard-empty">{tr("pdf.open")}</div>;
    }

    return (
      <div className="pdf-viewer" aria-label={title}>
        {error && <div className="dashboard-empty">{error}</div>}
        <div ref={containerRef} className="pdf-viewer-pages" hidden={!!error} />
        {pageCount > 0 && (
          <div className="pdf-viewer-toolbar">
            <button
              type="button"
              onClick={() =>
                scrollToPage(Math.max(1, currentPageRef.current - 1))}
              disabled={currentPage <= 1}
              title={tr("pdf.prevPage")}
            >
              <ChevronLeft size={14} />
            </button>
            <span>{pageLabel}</span>
            <button
              type="button"
              onClick={() =>
                scrollToPage(
                  Math.min(pageCount, currentPageRef.current + 1),
                )}
              disabled={currentPage >= pageCount}
              title={tr("pdf.nextPage")}
            >
              <ChevronRight size={14} />
            </button>
          </div>
        )}
      </div>
    );
  },
);
