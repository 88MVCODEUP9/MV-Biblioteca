import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type Ref,
} from 'react';

import {
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Download,
  Loader2,
  Maximize,
  Minimize,
  RotateCw,
  X,
} from 'lucide-react';

import {
  READER_BUTTON_CLASS,
  clamp,
  useAutoHideControls,
  useBodyScrollLock,
  useEntranceTransition,
  useFullscreen,
  usePageZoom,
  useViewport,
  ZoomBar,
} from './reader-kit';
import { MAX_ZOOM, MIN_ZOOM } from './ZoomBar';

/* ─────────────────────────────────────────────────────────────────────────────
   ReaderShell
   ─────────────────────────────────────────────────────────────────────────────
   Interface e lógica ÚNICAS de leitura, usadas por PDF e EPUB:

   - cabeçalho (fechar, capa, título, zoom, páginas, girar, baixar, tela cheia)
   - área de leitura com loading / erro / página centralizada
   - setas laterais, rodapé mobile/tablet, dica de atalhos no desktop
   - teclado, Ctrl + roda, toque (deslizar / toque duplo), auto-ocultar controles

   Cada formato só entrega o conteúdo da página (children) e a navegação.
───────────────────────────────────────────────────────────────────────────── */

/** Quanto tempo (ms) um gesto do usuário continua valendo como "movimento dele". */
const PAN_INTENT_MS = 350;
/** Enquanto a página continua rolando por inércia, cada rolagem renova o gesto. */
const PAN_CHAIN_MS = 160;

export interface ReaderShellHandle {
  /** Mostra os controles de novo (ex.: atividade dentro do iframe do EPUB). */
  wake: () => void;
  /** Toque que começou dentro de conteúdo transformado (coordenadas locais). */
  localTouchStart: (x: number, y: number) => void;
  localTouchEnd: (x: number, y: number) => void;
  localTouchCancel: () => void;
  /** true quando a página está ampliada o bastante para arrastar em vez de virar. */
  isPanMode: () => boolean;
  /** Ctrl + roda / pinça vindos de dentro de um iframe. */
  wheelZoom: (deltaY: number) => void;
  /** Chamar ANTES de trocar página/capítulo: trava o scroll até o conteúdo novo assentar. */
  holdScroll: () => void;
}

export interface ReaderShellProps {
  ref?: Ref<ReaderShellHandle>;

  title: string;
  author: string;
  /** "PDF" ou "EPUB" — aparece embaixo do título. */
  formatLabel: string;
  coverUrl?: string;
  onClose: () => void;

  loading: boolean;
  loadingTitle: string;
  loadingSubtitle: string;

  error: string | null;
  errorTitle: string;
  errorPrimary?: { label: string; onClick: () => void };

  pageNumber: number | null;
  numPages: number | null;
  canPrev: boolean;
  canNext: boolean;
  onPrev: () => void;
  onNext: () => void;

  /** Tamanho real da página — usado no "ajustar à tela". */
  pageWidth: number;
  pageHeight: number;
  /** Exibe páginas de PDF em sequência vertical e navega pela rolagem. */
  continuousScroll?: boolean;

  onDownload?: () => void;
  /** ID do livro: guarda página e zoom. */
  storageKey?: string;

  /** Botões extras do cabeçalho (ex.: sumário do EPUB). */
  headerExtras?: ReactNode;
  /** Painel lateral opcional (ex.: sumário). */
  panel?: ReactNode;
  panelTitle?: string;
  panelOpen?: boolean;
  onClosePanel?: () => void;
  onTogglePanel?: () => void;

  children: (view: { scale: number; rotation: number }) => ReactNode;
}

const buttonClass = READER_BUTTON_CLASS;

/* Botões laterais: 15% de opacidade em repouso, 80% ao passar o mouse na lateral. */
const sideButtonClass = `
  fixed
  top-1/2
  -translate-y-1/2
  z-20
  flex
  items-center
  w-14 sm:w-24
  h-40 sm:h-[55vh]
  text-white
  opacity-15
  hover:opacity-80
  focus-visible:opacity-80
  active:opacity-80
  disabled:opacity-0
  disabled:pointer-events-none
  transition-opacity
  duration-200
`;

export function ReaderShell({
  ref,
  title,
  author,
  formatLabel,
  coverUrl,
  onClose,
  loading,
  loadingTitle,
  loadingSubtitle,
  error,
  errorTitle,
  errorPrimary,
  pageNumber,
  numPages,
  canPrev,
  canNext,
  onPrev,
  onNext,
  pageWidth,
  pageHeight,
  continuousScroll = false,
  onDownload,
  storageKey,
  headerExtras,
  panel,
  panelTitle,
  panelOpen = false,
  onClosePanel,
  onTogglePanel,
  children,
}: ReaderShellProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLElement>(null);
  const zoomMenuRef = useRef<HTMLDivElement>(null);
  const activeLevelRef = useRef<HTMLButtonElement | null>(null);

  const viewport = useViewport();
  const { isMobile } = viewport;

  const [rotation, setRotation] = useState(0);
  const [showZoomMenu, setShowZoomMenu] = useState(false);
  const [continuousPage, setContinuousPage] = useState(pageNumber ?? 1);

  const ready = !loading && !error;

  const zoom = usePageZoom({
    containerRef: contentRef,
    viewport,
    pageWidth,
    pageHeight,
    rotation,
    enabled: ready,
    storageKey,
  });

  const {
    scale,
    zoomMode,
    zoomIn,
    zoomOut,
    setManualZoom,
    fitToScreen,
  } = zoom;

  const { isFullscreen, toggleFullscreen } = useFullscreen(rootRef);

  const scrollToContinuousPage = useCallback((page: number) => {
    const container = contentRef.current;
    const target = container?.querySelector<HTMLElement>(`[data-reader-page="${page}"]`);
    if (!container || !target) return;

    const top = container.scrollTop + target.getBoundingClientRect().top - container.getBoundingClientRect().top;
    container.scrollTo({ top, behavior: 'smooth' });
  }, []);

  const navigatePrevious = useCallback(() => {
    if (continuousScroll) scrollToContinuousPage(Math.max(continuousPage - 1, 1));
    else onPrev();
  }, [continuousPage, continuousScroll, onPrev, scrollToContinuousPage]);

  const navigateNext = useCallback(() => {
    if (continuousScroll) scrollToContinuousPage(Math.min(continuousPage + 1, numPages ?? continuousPage));
    else onNext();
  }, [continuousPage, continuousScroll, numPages, onNext, scrollToContinuousPage]);

  /* ─────────────────────────────────────────────────────────────────────────
     Zoom sem "pular": guarda o ponto central visível e o devolve ao centro
     depois de cada mudança de escala (senão a página ampliada vai para o canto).
  ───────────────────────────────────────────────────────────────────────── */

  const centerRatio = useRef({ x: 0.5, y: 0.5 });

  // Última posição de rolagem escolhida pelo usuário (em pixels).
  const scrollMemory = useRef({ left: 0, top: 0 });
  const continuousScrollInitialized = useRef(false);

  // Enquanto uma troca de página está em andamento (conteúdo novo carregando,
  // altura do conteúdo oscilando), o navegador "prende" o scrollTop e dispara
  // eventos de scroll com valores falsos. Congelamos a memória nesse período.
  const scrollFrozen = useRef(false);
  const unlockTimer = useRef<number | null>(null);
  const lockObserver = useRef<ResizeObserver | null>(null);
  const lockCleanup = useRef<(() => void) | null>(null);

  const readScrollPosition = useCallback(() => {
    const element = contentRef.current;

    if (!element) return;

    const { scrollLeft, scrollTop, scrollWidth, scrollHeight, clientWidth, clientHeight } = element;

    scrollMemory.current = { left: scrollLeft, top: scrollTop };

    centerRatio.current = {
      x: scrollWidth ? (scrollLeft + clientWidth / 2) / scrollWidth : 0.5,
      y: scrollHeight ? (scrollTop + clientHeight / 2) / scrollHeight : 0.5,
    };
  }, []);

  /*
   * POSIÇÃO HORIZONTAL TRAVADA
   * ──────────────────────────
   * A caixa do ZoomBar (e a roda / toque / barra de rolagem) escolhe a posição
   * para os lados. Guardamos essa escolha como proporção (0 = esquerda,
   * 1 = direita) e a devolvemos depois de QUALQUER mudança que não tenha
   * partido do usuário: virar página, zoom, rotação, página nova carregando,
   * foco do navegador… Só um novo gesto do usuário muda a posição.
   */
  const pinX = useRef(0.5);
  const [positionLocked, setPositionLocked] = useState(false);
  const positionLockedRef = useRef(false);
  const panIntentUntil = useRef(0);
  const pointerHeld = useRef(false);

  const userIsPanning = useCallback(
    () => !positionLockedRef.current && (pointerHeld.current || performance.now() < panIntentUntil.current),
    []
  );

  const markPanIntent = useCallback((ms: number = PAN_INTENT_MS) => {
    panIntentUntil.current = Math.max(panIntentUntil.current, performance.now() + ms);
  }, []);

  /** Guarda a posição atual como a escolhida pelo usuário. */
  const pinFromElement = useCallback(() => {
    const element = contentRef.current;

    if (!element) return;

    const max = element.scrollWidth - element.clientWidth;

    // Sem nada para rolar a posição escolhida é preservada (não vira 0).
    if (max <= 1) return;

    pinX.current = Math.min(1, Math.max(0, element.scrollLeft / max));
  }, []);

  /** Devolve a página à posição travada. */
  const applyPinX = useCallback(() => {
    const element = contentRef.current;

    if (!element) return;

    const max = element.scrollWidth - element.clientWidth;

    if (max <= 1) return;

    const target = Math.round(pinX.current * max);

    if (Math.abs(element.scrollLeft - target) > 1) element.scrollLeft = target;
  }, []);

  /** "Ajustar à tela": zera a trava (volta ao centro) e ajusta. */
  const fitAndCenter = useCallback(() => {
    if (!positionLockedRef.current) pinX.current = 0.5;
    panIntentUntil.current = 0;
    fitToScreen();
  }, [fitToScreen]);

  const releaseScrollLock = useCallback(() => {
    if (unlockTimer.current !== null) {
      window.clearTimeout(unlockTimer.current);
      unlockTimer.current = null;
    }

    lockCleanup.current?.();
    lockCleanup.current = null;

    lockObserver.current?.disconnect();
    lockObserver.current = null;

    scrollFrozen.current = false;
  }, []);

  /*
   * Trava a posição de rolagem durante a troca de página / capítulo:
   *  1. congela a memória (eventos de scroll gerados pelo próprio navegador
   *     ao encolher/crescer o conteúdo não sobrescrevem a posição do usuário);
   *  2. devolve a posição guardada agora e a cada mudança de tamanho do
   *     conteúdo, até a página nova terminar de carregar;
   *  3. se o usuário rolar de propósito (roda, toque, teclado), solta a trava.
   * Pode ser chamada várias vezes: a posição salva na 1ª chamada é mantida.
   */
  const lockScroll = useCallback(() => {
    const element = contentRef.current;

    if (!element) return;

    if (!scrollFrozen.current) {
      readScrollPosition();
    }

    scrollFrozen.current = true;

    // Trocar de página nunca é um gesto de rolagem do usuário.
    panIntentUntil.current = 0;

    const restore = () => {
      const { top } = scrollMemory.current;

      applyPinX();
      if (element.scrollTop !== top) element.scrollTop = top;
    };

    restore();
    // A cada chamada, de novo no próximo quadro (o conteúdo novo assenta depois).
    window.requestAnimationFrame(restore);

    if (unlockTimer.current === null) {
      const userScroll = () => {
        releaseScrollLock();
        readScrollPosition();
      };

      const events = ['wheel', 'touchmove', 'pointerdown', 'keydown'] as const;

      events.forEach((name) =>
        element.addEventListener(name, userScroll, { passive: true })
      );

      lockCleanup.current = () =>
        events.forEach((name) => element.removeEventListener(name, userScroll));

      if (typeof ResizeObserver !== 'undefined') {
        lockObserver.current = new ResizeObserver(restore);
        lockObserver.current.observe(element);
        Array.from(element.children).forEach((child) =>
          lockObserver.current?.observe(child)
        );
      }
    } else {
      window.clearTimeout(unlockTimer.current);
    }

    unlockTimer.current = window.setTimeout(() => {
      unlockTimer.current = null;
      restore();
      releaseScrollLock();
      readScrollPosition();
    }, 450);
  }, [applyPinX, readScrollPosition, releaseScrollLock]);

  useEffect(() => {
    const element = contentRef.current;

    if (!element) return;

    let frame = 0;

    // Descobrir a página visível percorre todas as páginas: faz no máximo
    // uma vez por quadro, senão HQs longas travam a rolagem.
    const updateVisiblePage = () => {
      frame = 0;

      const viewportCenter = element.getBoundingClientRect().top + element.clientHeight / 2;
      const pages = Array.from(element.querySelectorAll<HTMLElement>('[data-reader-page]'));
      const visiblePage = pages.reduce((closest, page) => {
        const distance = Math.abs(page.getBoundingClientRect().top + page.offsetHeight / 2 - viewportCenter);
        return distance < closest.distance
          ? { page: Number(page.dataset.readerPage), distance }
          : closest;
      }, { page: 1, distance: Number.POSITIVE_INFINITY });
      setContinuousPage(visiblePage.page);
    };

    const remember = () => {
      if (scrollFrozen.current) {
        // Durante a troca de página o navegador "puxa" o scroll: desfaz.
        if (!userIsPanning()) applyPinX();
        return;
      }

      if (userIsPanning()) {
        // Movimento do usuário: vira a nova posição travada (e a inércia
        // do toque / da roda continua valendo como gesto dele).
        markPanIntent(PAN_CHAIN_MS);
        pinFromElement();
      } else {
        // Movimento que NÃO foi do usuário (layout, foco, navegador): desfaz.
        applyPinX();
      }

      readScrollPosition();

      if (continuousScroll && !frame) {
        frame = window.requestAnimationFrame(updateVisiblePage);
      }
    };

    const intent = () => markPanIntent();
    const pressed = () => { pointerHeld.current = true; };
    const released = () => { pointerHeld.current = false; };

    // Só gestos de rolagem contam (a roda com Ctrl é zoom, não rolagem).
    const wheelIntent = (event: WheelEvent) => {
      if (!event.ctrlKey) intent();
    };

    element.addEventListener('scroll', remember, { passive: true });
    element.addEventListener('wheel', wheelIntent, { passive: true });
    element.addEventListener('touchmove', intent, { passive: true });
    element.addEventListener('pointerdown', pressed, { passive: true });
    window.addEventListener('pointerup', released);
    window.addEventListener('pointercancel', released);

    return () => {
      element.removeEventListener('scroll', remember);
      element.removeEventListener('wheel', wheelIntent);
      element.removeEventListener('touchmove', intent);
      element.removeEventListener('pointerdown', pressed);
      window.removeEventListener('pointerup', released);
      window.removeEventListener('pointercancel', released);
      if (frame) window.cancelAnimationFrame(frame);
      pointerHeld.current = false;
      releaseScrollLock();
    };
  }, [
    applyPinX,
    continuousScroll,
    markPanIntent,
    pinFromElement,
    readScrollPosition,
    releaseScrollLock,
    userIsPanning,
  ]);

  // Conteúdo que muda de tamanho sozinho (página nova, imagens, fontes do EPUB):
  // a posição travada é reaplicada, a menos que o usuário esteja mexendo.
  useEffect(() => {
    const element = contentRef.current;

    if (!element || typeof ResizeObserver === 'undefined') return;

    const observer = new ResizeObserver(() => {
      if (!scrollFrozen.current && !userIsPanning()) applyPinX();
    });

    observer.observe(element);
    Array.from(element.children).forEach((child) => observer.observe(child));

    return () => observer.disconnect();
  }, [applyPinX, pageNumber, scale, rotation, ready, userIsPanning]);

  // ZOOM / ROTAÇÃO: mantém o ponto central visível (comportamento original).
  useLayoutEffect(() => {
    const element = contentRef.current;

    if (!element) return;

    // HQ: enquanto o leitor ainda está carregando não há páginas para medir;
    // inicializar agora faria a 1ª mudança de zoom pular para o MEIO da HQ.
    if (continuousScroll && !ready) return;

    if (continuousScroll && !continuousScrollInitialized.current) {
      element.scrollLeft = 0;
      element.scrollTop = 0;
      continuousScrollInitialized.current = true;
      // HQ ampliada abre no começo (esquerda); sem excesso, fica centralizada.
      pinX.current = element.scrollWidth - element.clientWidth > 1 ? 0 : 0.5;
      readScrollPosition();
      return;
    }

    // Horizontal: devolve a posição TRAVADA (não recentraliza). Vertical: mantém
    // o ponto central visível, como antes.
    applyPinX();
    element.scrollTop = centerRatio.current.y * element.scrollHeight - element.clientHeight / 2;

    // Atualiza a memória (em px) para a nova escala; senão a trava de troca de
    // página devolveria pixels da escala antiga.
    readScrollPosition();
  }, [applyPinX, continuousScroll, ready, scale, readScrollPosition]);

  // TROCA DE PÁGINA: NÃO recentraliza nem volta ao topo — preserva o scroll.
  // (A 1ª página, quando pageNumber sai de null, continua centralizada pelo
  // efeito de zoom acima.)
  const previousPageNumber = useRef<number | null>(pageNumber);

  useLayoutEffect(() => {
    const previous = previousPageNumber.current;

    previousPageNumber.current = pageNumber;

    if (previous === null || pageNumber === null || previous === pageNumber) {
      return;
    }

    lockScroll();
  }, [pageNumber, lockScroll]);

  useBodyScrollLock();

  const { visible: showControls, wake: wakeHeader } = useAutoHideControls({
    suspended: loading || Boolean(error) || showZoomMenu || panelOpen,
  });

  // A barra de zoom some mais cedo (2,5 s) para não atrapalhar a leitura
  // e volta a qualquer toque / movimento do mouse.
  const { visible: showZoomBar, wake: wakeZoomBar } = useAutoHideControls({
    idleMs: 2500,
    suspended: loading || Boolean(error),
  });

  const wakeControls = useCallback(() => {
    wakeHeader();
    wakeZoomBar();
  }, [wakeHeader, wakeZoomBar]);

  const entranceClass = useEntranceTransition();

  const rotate = useCallback(() => {
    setRotation((current) => (current + 90) % 360);
  }, []);

  /* ─────────────────────────────────────────────────────────────────────────
     Teclado
  ───────────────────────────────────────────────────────────────────────── */

  useEffect(() => {
    const handleKeyboard = (event: KeyboardEvent) => {
      const target = event.target instanceof HTMLElement ? event.target : null;
      if (event.defaultPrevented) return;

      if (
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT' ||
        (event.key === ' ' && Boolean(target?.closest('button, a, [role="button"]'))) ||
        target?.isContentEditable
      ) {
        return;
      }

      // Não sequestra atalhos do navegador (Ctrl+R, Ctrl++, Ctrl+0...).
      if (event.ctrlKey || event.metaKey || event.altKey) return;

      wakeControls();

      switch (event.key) {
        case 'Escape':
          if (showZoomMenu) {
            setShowZoomMenu(false);
          } else if (panelOpen) {
            onClosePanel?.();
          } else if (document.fullscreenElement) {
            document.exitFullscreen().catch(() => {});
          } else {
            onClose();
          }
          break;

        case 'ArrowRight':
        case 'PageDown':
        case ' ':
          event.preventDefault();
          navigateNext();
          break;

        case 'ArrowLeft':
        case 'PageUp':
          event.preventDefault();
          navigatePrevious();
          break;

        case '+':
        case '=':
          event.preventDefault();
          zoomIn();
          break;

        case '-':
        case '_':
          event.preventDefault();
          zoomOut();
          break;

        case '0':
          event.preventDefault();
          fitAndCenter();
          break;

        case 'r':
        case 'R':
          event.preventDefault();
          rotate();
          break;

        case 'f':
        case 'F':
          event.preventDefault();
          void toggleFullscreen();
          break;

        case 't':
        case 'T':
          if (onTogglePanel) {
            event.preventDefault();
            onTogglePanel();
          }
          break;
      }
    };

    document.addEventListener('keydown', handleKeyboard);

    return () => document.removeEventListener('keydown', handleKeyboard);
  }, [
    fitAndCenter,
    onClose,
    onClosePanel,
    navigateNext,
    navigatePrevious,
    onTogglePanel,
    panelOpen,
    rotate,
    showZoomMenu,
    toggleFullscreen,
    wakeControls,
    zoomIn,
    zoomOut,
  ]);

  /* ─────────────────────────────────────────────────────────────────────────
     Ctrl + roda = zoom
  ───────────────────────────────────────────────────────────────────────── */

  const wheelZoom = useCallback(
    (deltaY: number) => {
      if (deltaY < 0) zoomIn();
      else zoomOut();
    },
    [zoomIn, zoomOut]
  );

  useEffect(() => {
    const element = contentRef.current;

    if (!element) return;

    const handleWheel = (event: WheelEvent) => {
      if (!event.ctrlKey) return;

      event.preventDefault();
      wheelZoom(event.deltaY);
    };

    element.addEventListener('wheel', handleWheel, { passive: false });

    return () => element.removeEventListener('wheel', handleWheel);
  }, [wheelZoom]);

  /* ─────────────────────────────────────────────────────────────────────────
     Fecha o menu de zoom ao clicar fora
  ───────────────────────────────────────────────────────────────────────── */

  useEffect(() => {
    if (!showZoomMenu) return;

    const handlePointerDown = (event: MouseEvent | TouchEvent) => {
      if (!zoomMenuRef.current?.contains(event.target as Node)) {
        setShowZoomMenu(false);
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown);

    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
    };
  }, [showZoomMenu]);

  // Ao abrir o menu, mostra o nível atual (a lista tem 78 opções).
  useEffect(() => {
    if (showZoomMenu) {
      activeLevelRef.current?.scrollIntoView({ block: 'center' });
    }
  }, [showZoomMenu]);

  /* ─────────────────────────────────────────────────────────────────────────
     Gestos: deslizar para trocar de página / toque duplo para ampliar
  ───────────────────────────────────────────────────────────────────────── */

  const touchStart = useRef<{ x: number; y: number } | null>(null);
  const lastTapTime = useRef(0);
  const scaleRef = useRef(scale);
  const rotationRef = useRef(rotation);

  useEffect(() => {
    scaleRef.current = scale;
    rotationRef.current = rotation;
  }, [scale, rotation]);

  const runGesture = useCallback(
    (dx: number, dy: number) => {
      wakeControls();

      // Toque (quase sem movimento) → toque duplo amplia / ajusta.
      if (Math.hypot(dx, dy) < 10) {
        const now = Date.now();

        if (now - lastTapTime.current < 300) {
          lastTapTime.current = 0;

          if (zoomMode === 'manual') fitAndCenter();
          else setManualZoom(scale * 1.5);
        } else {
          lastTapTime.current = now;
        }

        return;
      }

      lastTapTime.current = 0;

      // Deslizar na horizontal (só quando a página não está bem ampliada,
      // para não brigar com o arrastar da página).
      if (!continuousScroll && Math.abs(dx) > 60 && Math.abs(dy) < 100 && scale <= 1.3) {
        if (dx < 0) navigateNext();
        else navigatePrevious();
      }
    },
    [continuousScroll, fitAndCenter, navigateNext, navigatePrevious, scale, setManualZoom, wakeControls, zoomMode]
  );

  const handleTouchStart = (event: React.TouchEvent) => {
    wakeControls();

    if (event.touches.length !== 1) {
      touchStart.current = null;
      return;
    }

    touchStart.current = {
      x: event.touches[0].clientX,
      y: event.touches[0].clientY,
    };
  };

  const handleTouchEnd = (event: React.TouchEvent) => {
    const start = touchStart.current;

    touchStart.current = null;

    if (!start) return;

    const touch = event.changedTouches[0];

    runGesture(touch.clientX - start.x, touch.clientY - start.y);
  };

  useImperativeHandle(
    ref,
    () => ({
      wake: wakeControls,

      localTouchStart: (x, y) => {
        touchStart.current = { x, y };
      },

      localTouchEnd: (x, y) => {
        const start = touchStart.current;

        touchStart.current = null;

        if (!start) return;

        // Converte o deslocamento (feito dentro da página girada/ampliada)
        // para pixels reais da tela.
        const radians = (rotationRef.current * Math.PI) / 180;
        const localDx = x - start.x;
        const localDy = y - start.y;
        const factor = scaleRef.current;

        runGesture(
          (localDx * Math.cos(radians) - localDy * Math.sin(radians)) * factor,
          (localDx * Math.sin(radians) + localDy * Math.cos(radians)) * factor
        );
      },

      localTouchCancel: () => {
        touchStart.current = null;
      },

      isPanMode: () => scaleRef.current > 1.3,

      wheelZoom,

      holdScroll: lockScroll,
    }),
    [lockScroll, runGesture, wakeControls, wheelZoom]
  );

  /* ─────────────────────────────────────────────────────────────────────────
     Render
  ───────────────────────────────────────────────────────────────────────── */

  const displayPage = continuousScroll ? continuousPage : pageNumber;

  const restored = useRef(false);
  useEffect(() => {
    if (!storageKey || !ready || !numPages || !displayPage) return;
    try {
      if (continuousScroll && !restored.current) {
        restored.current = true;
        const page = Number(localStorage.getItem(`mv_page:${storageKey}`));
        if (page > 1) { window.setTimeout(() => scrollToContinuousPage(page), 300); return; }
      }
      localStorage.setItem(`mv_page:${storageKey}`, String(displayPage));
    } catch { /* opcional */ }
  }, [storageKey, ready, numPages, displayPage, continuousScroll, scrollToContinuousPage]);
  const pageLabel = `${displayPage ?? '—'} / ${numPages ?? '—'}`;

  // Progresso de 0% (primeira página) a 100% (última página).
  const progress =
    displayPage && numPages && numPages > 1
      ? clamp(((displayPage - 1) / (numPages - 1)) * 100, 0, 100)
      : 0;

  return (
    <div
      ref={rootRef}
      role="dialog"
      aria-modal="true"
      aria-label={`Leitor de ${title}`}
      className={`
        pdf-reader-root
        fixed inset-0 z-[1000]
        flex flex-col
        bg-[#09090b]
        text-[var(--text)]
        overflow-hidden
        transition-[opacity,transform]
        duration-300 ease-out
        ${entranceClass}
      `}
      onMouseMove={wakeControls}
      onClick={(event) => {
        if (event.target === event.currentTarget) wakeControls();
      }}
    >
      {/* BARRA DE AÇÕES SUPERIOR */}

      <header
        aria-hidden={!showZoomBar}
        className={`
          relative
          z-30
          flex
          items-center
          gap-2
          px-3 sm:px-4
          py-2
          min-h-[56px]
          shrink-0
          bg-[var(--bg-2)]
          shadow-lg
          transition-[opacity,transform]
          duration-300 ease-out
          ${
            showControls
              ? 'opacity-100 translate-y-0 pointer-events-auto'
              : 'opacity-0 -translate-y-3 pointer-events-none'
          }
        `}
      >
        {/* Fechar */}

        <button
          type="button"
          onClick={onClose}
          className={buttonClass + ' w-10 h-10 hover:text-red-400 hover:bg-red-400/10'}
          aria-label="Fechar leitor"
          title="Fechar (Esc)"
        >
          <X className="w-5 h-5" />
        </button>

        {/* Capa */}

        {!isMobile && coverUrl && (
          <img
            src={coverUrl}
            alt=""
            className="w-8 h-11 object-cover rounded-md shadow-lg shrink-0"
            onError={(event) => {
              (event.target as HTMLImageElement).style.display = 'none';
            }}
          />
        )}

        {/* Informações */}

        <div className="flex-1 min-w-0">
          <p className="text-sm font-semibold truncate">{title}</p>

          <p className="text-[11px] text-[var(--text-muted)] truncate">
            {isMobile ? pageLabel : `${author} · ${formatLabel} · ${pageLabel}`}
          </p>
        </div>

        {/* Extras do formato (ex.: sumário) */}

        {headerExtras}

        {/* Ações: tela cheia · girar · baixar */}

        <div
          className={`
            flex
            items-center
            gap-0.5
            p-1
            rounded-xl
            bg-[var(--bg-3)]
            border
            border-[var(--border)]
            shrink-0
          `}
          role="toolbar"
          aria-label="Ações do leitor"
        >
          <button
            type="button"
            onClick={() => void toggleFullscreen()}
            className={buttonClass + ' w-9 h-9'}
            title={isFullscreen ? 'Sair da tela cheia (F)' : 'Tela cheia (F)'}
            aria-label={isFullscreen ? 'Sair da tela cheia' : 'Tela cheia'}
          >
            {isFullscreen ? (
              <Minimize className="w-4 h-4" />
            ) : (
              <Maximize className="w-4 h-4" />
            )}
          </button>

          <button
            type="button"
            onClick={rotate}
            className={buttonClass + ' w-9 h-9'}
            title="Girar página / orientação (R)"
            aria-label="Girar página"
          >
            <RotateCw className="w-4 h-4" />
          </button>

          {onDownload && (
            <button
              type="button"
              onClick={onDownload}
              className={buttonClass + ' w-9 h-9'}
              title={`Baixar ${formatLabel}`}
              aria-label={`Baixar ${formatLabel}`}
            >
              <Download className="w-4 h-4" />
            </button>
          )}
        </div>
      </header>

      {/* LINHA DE PROGRESSO (sempre visível, colada abaixo da barra) */}

      <div
        role="progressbar"
        aria-label="Progresso de leitura"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(progress)}
        className="relative z-30 h-[3px] shrink-0 bg-white/10"
      >
        <div
          className="h-full bg-[var(--gold)] transition-[width] duration-300 ease-out"
          style={{ width: `${progress}%` }}
        />
      </div>

      {/* ÁREA DE LEITURA */}

      <main
        ref={contentRef}
        className="
          relative
          flex-1
          min-h-0
          overflow-auto
          bg-[#18181c]
          scrollbar-thin
        "
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
      >
        {/* Background */}

        <div
          className={`
            pointer-events-none
            fixed
            inset-0
            opacity-30
            bg-[radial-gradient(circle_at_center,rgba(255,255,255,.04),transparent_60%)]
          `}
        />

        {/* Loading */}

        {loading && !error && (
          <div
            className="
              absolute
              inset-0
              z-20
              flex
              flex-col
              items-center
              justify-center
              gap-4
              bg-[#18181c]
            "
          >
            <div
              className="
                w-14 h-14
                rounded-2xl
                flex
                items-center
                justify-center
                bg-[var(--gold-glow)]
              "
            >
              <Loader2 className="w-7 h-7 animate-spin text-[var(--gold)]" />
            </div>

            <div className="text-center">
              <p className="text-sm font-medium">{loadingTitle}</p>

              <p className="mt-1 text-xs text-[var(--text-muted)]">
                {loadingSubtitle}
              </p>
            </div>
          </div>
        )}

        {/* Erro */}

        {error && (
          <div
            className="
              absolute
              inset-0
              z-20
              flex
              items-center
              justify-center
              p-6
            "
          >
            <div
              className="
                max-w-md
                w-full
                p-8
                rounded-3xl
                text-center
                bg-[var(--bg-2)]
                border
                border-[var(--border)]
                shadow-2xl
              "
            >
              <div
                className="
                  mx-auto
                  mb-5
                  w-16 h-16
                  rounded-2xl
                  flex
                  items-center
                  justify-center
                  bg-red-500/10
                "
              >
                <BookOpen className="w-8 h-8 text-red-400" />
              </div>

              <h2 className="text-base font-semibold">{errorTitle}</h2>

              <p className="mt-2 text-sm leading-relaxed text-[var(--text-muted)]">
                {error}
              </p>

              <div className="mt-6 flex flex-wrap justify-center gap-2">
                {errorPrimary && (
                  <button
                    type="button"
                    onClick={errorPrimary.onClick}
                    className="
                      px-4 py-2.5
                      rounded-xl
                      text-sm
                      font-medium
                      bg-[var(--gold)]
                      text-[var(--bg)]
                      hover:brightness-110
                      transition
                    "
                  >
                    {errorPrimary.label}
                  </button>
                )}

                {onDownload && (
                  <button
                    type="button"
                    onClick={onDownload}
                    className="
                      px-4 py-2.5
                      rounded-xl
                      text-sm
                      font-medium
                      bg-[var(--bg-3)]
                      border
                      border-[var(--border)]
                      hover:bg-[var(--bg-4)]
                      transition
                    "
                  >
                    Baixar
                  </button>
                )}

                <button
                  type="button"
                  onClick={onClose}
                  className="
                    px-4 py-2.5
                    rounded-xl
                    text-sm
                    font-medium
                    bg-red-500/10
                    text-red-400
                    hover:bg-red-500/20
                    transition
                  "
                >
                  Fechar
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Página */}

        <div
          className={`
            relative
            z-10
            flex
            min-h-full
            min-w-full
            w-max
            ${continuousScroll ? 'items-start justify-start' : 'items-center justify-center'}
            px-0
            sm:px-4
            py-3
            sm:py-6
          `}
          style={{
            touchAction: scale > 1.25 ? 'pan-x pan-y' : 'pan-y',
          }}
        >
          {/*
            Centraliza a página. `w-max min-w-full` deixa este contêiner
            crescer junto com a página ampliada, então os dois lados ficam
            alcançáveis pela rolagem (sem cortar a esquerda). A escala é
            aplicada pelo próprio conteúdo (Page do PDF / ScaledStage do EPUB).
          */}
          {/* HQ: a coluna cresce com o zoom (w-max) para a rolagem alcançar os DOIS lados. */}
          <div className={continuousScroll ? 'w-max min-w-full select-none' : 'select-none'}>
            {children({ scale, rotation })}
          </div>
        </div>

        {/* Botões laterais de passar página: discretos (15%) e 80% no hover */}

        {ready && (
          <>
            <button
              type="button"
              onClick={navigatePrevious}
              disabled={continuousScroll ? continuousPage <= 1 : !canPrev}
              className={`${sideButtonClass} left-0 justify-start pl-1 sm:pl-3`}
              title="Página anterior (←)"
              aria-label="Página anterior"
            >
              <ChevronLeft className="w-7 h-7 sm:w-9 sm:h-9" />
            </button>

            <button
              type="button"
              onClick={navigateNext}
              disabled={continuousScroll ? continuousPage >= (numPages ?? 0) : !canNext}
              className={`${sideButtonClass} right-0 justify-end pr-1 sm:pr-3`}
              title="Próxima página (→)"
              aria-label="Próxima página"
            >
              <ChevronRight className="w-7 h-7 sm:w-9 sm:h-9" />
            </button>
          </>
        )}

        {/* Painel lateral (sumário) */}

        {panelOpen && panel && (
          <aside
            className="
              fixed
              left-0
              bottom-0
              z-40
              w-[300px]
              max-w-[85vw]
              bg-[var(--bg-2)]
              border-r
              border-[var(--border)]
              shadow-2xl
              overflow-y-auto
            "
            style={{ top: 59 }}
          >
            <div
              className="
                sticky
                top-0
                z-10
                flex items-center
                justify-between
                px-4 py-3
                bg-[var(--bg-2)]
                border-b
                border-[var(--border)]
              "
            >
              <h2 className="text-sm font-semibold text-[var(--text)]">
                {panelTitle}
              </h2>

              <button
                type="button"
                onClick={onClosePanel}
                className={buttonClass + ' w-8 h-8'}
                aria-label={`Fechar ${panelTitle ?? 'painel'}`}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <nav className="p-2">{panel}</nav>
          </aside>
        )}
      </main>

      {/* BARRA DE ZOOM FLUTUANTE — só existe dentro do leitor */}

      {ready && (
        <ZoomBar
          zoom={Math.round(scale * 100)}
          onZoomIn={zoomIn}
          onZoomOut={zoomOut}
          onReset={fitAndCenter}
          onPan={markPanIntent}
          positionLocked={positionLocked}
          onPositionChange={(position) => { pinX.current = position; }}
          onTogglePositionLock={() => {
            const locked = !positionLockedRef.current;
            if (locked) pinFromElement();
            positionLockedRef.current = locked;
            panIntentUntil.current = 0;
            setPositionLocked(locked);
            wakeControls();
          }}
          scrollRef={contentRef}
          minZoom={MIN_ZOOM}
          maxZoom={MAX_ZOOM}
          hidden={!showControls}
          onActivity={wakeControls}
        />
      )}
    </div>
  );
}

/* ─────────────────────────────────────────────────────────────────────────────
   ScaledStage
   ─────────────────────────────────────────────────────────────────────────────
   Para conteúdo que NÃO escala sozinho (EPUB): mantém o espaço de layout igual
   ao tamanho ampliado/girado, para a rolagem da página funcionar como no PDF.
───────────────────────────────────────────────────────────────────────────── */

interface ScaledStageProps {
  width: number;
  height: number;
  scale: number;
  rotation: number;
  children: ReactNode;
}

export function ScaledStage({
  width,
  height,
  scale,
  rotation,
  children,
}: ScaledStageProps) {
  const swapped = rotation % 180 !== 0;

  return (
    <div
      className="relative shrink-0"
      style={{
        width: (swapped ? height : width) * scale,
        height: (swapped ? width : height) * scale,
      }}
    >
      <div
        className="absolute"
        style={{
          left: '50%',
          top: '50%',
          width,
          height,
          transform: `translate(-50%, -50%) rotate(${rotation}deg) scale(${scale})`,
          transformOrigin: 'center center',
        }}
      >
        {children}
      </div>
    </div>
  );
}
