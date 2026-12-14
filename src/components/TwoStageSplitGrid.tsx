import { useEffect, useRef, type ReactNode } from 'react';

interface TwoStageSplitGridProps {
  children: ReactNode;
  className?: string;
  enabled?: boolean;
}

const DOCK_TOP_PX = 12;
const BOUNDARY_COOLDOWN_MS = 320;

/**
 * Two-stage desktop split workspace:
 * - Stage 1 (top of page): whole document scrolls normally past header & controls until
 *   this two-column workspace reaches the top of the viewport.
 * - Stage 2 (workspace reached): left (<aside>) and right (<section>) columns lock to
 *   aligned top/bottom viewport bounds (calc(100dvh - 1.5rem)) and scroll independently.
 * - Mobile/tablet (< lg): stacks naturally in normal page flow with zero nested scrollbars.
 */
export function TwoStageSplitGrid({
  children,
  className = '',
  enabled = true,
}: TwoStageSplitGridProps) {
  const gridRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!enabled) return;
    const gridEl = gridRef.current;
    if (!gridEl) return;

    const hitTopTimestamps = new WeakMap<HTMLElement, number>();
    const prevScrollTopMap = new WeakMap<HTMLElement, number>();

    const getPanels = (): [HTMLElement | null, HTMLElement | null] => {
      const aside = gridEl.querySelector<HTMLElement>(':scope > aside');
      const section = gridEl.querySelector<HTMLElement>(':scope > section');
      return [aside, section];
    };

    const handlePanelScroll = (e: Event) => {
      const target = e.target as HTMLElement | null;
      if (!target || target.parentElement !== gridEl) return;
      const prev = prevScrollTopMap.get(target) ?? 0;
      const next = target.scrollTop;
      if (prev > 1 && next <= 0) {
        hitTopTimestamps.set(target, performance.now());
      }
      prevScrollTopMap.set(target, next);
    };

    const handleWheel = (e: WheelEvent) => {
      if (window.innerWidth < 1024) return;
      if (e.ctrlKey || e.metaKey) return;

      const lineHeight = 32;
      const dy =
        e.deltaMode === 1
          ? e.deltaY * lineHeight
          : e.deltaMode === 2
            ? e.deltaY * window.innerHeight
            : e.deltaY;

      if (dy === 0 || Math.abs(e.deltaX) > Math.abs(dy)) return;

      const rect = gridEl.getBoundingClientRect();
      const maxPageScrollY = Math.max(
        0,
        document.documentElement.scrollHeight - window.innerHeight
      );
      const isDocked =
        rect.top <= DOCK_TOP_PX + 2 || window.scrollY >= maxPageScrollY - 2;

      // Stage 1: whole page scrolls normally until workspace docks cleanly in viewport
      if (!isDocked) {
        if (dy > 0) {
          const remainingToDock = Math.max(
            0,
            Math.min(rect.top - DOCK_TOP_PX, maxPageScrollY - window.scrollY)
          );
          if (remainingToDock > 0) {
            e.preventDefault();
            window.scrollBy({ top: Math.min(dy, remainingToDock), behavior: 'auto' });
          }
          return;
        }
        if (window.scrollY > 0) {
          e.preventDefault();
          window.scrollBy({ top: dy, behavior: 'auto' });
        }
        return;
      }

      // Stage 2: independent scrolling for hovered column
      const targetNode = e.target as Node | null;
      const [leftEl, rightEl] = getPanels();
      const panel =
        targetNode && leftEl?.contains(targetNode)
          ? leftEl
          : targetNode && rightEl?.contains(targetNode)
            ? rightEl
            : null;

      if (!panel) {
        if (dy > 0) {
          e.preventDefault();
        } else if (window.scrollY > 0) {
          e.preventDefault();
          window.scrollBy({ top: dy, behavior: 'auto' });
        }
        return;
      }

      const canScrollPanel = panel.scrollHeight > panel.clientHeight + 1;
      if (!canScrollPanel) {
        if (dy > 0) {
          e.preventDefault();
        } else if (window.scrollY > 0) {
          e.preventDefault();
          window.scrollBy({ top: dy, behavior: 'auto' });
        }
        return;
      }

      if (dy > 0) {
        const atBottom =
          panel.scrollTop + panel.clientHeight >= panel.scrollHeight - 1;
        if (atBottom) {
          e.preventDefault();
        }
        return;
      }

      // dy < 0 inside docked panel
      if (panel.scrollTop > 0) {
        return;
      }

      // Panel is already at scrollTop === 0: absorb brief trackpad momentum, then hand back to Stage 1
      const hitTopAt = hitTopTimestamps.get(panel) ?? 0;
      if (performance.now() - hitTopAt < BOUNDARY_COOLDOWN_MS) {
        e.preventDefault();
        return;
      }

      if (window.scrollY > 0) {
        e.preventDefault();
        window.scrollBy({ top: dy, behavior: 'auto' });
      }
    };

    gridEl.addEventListener('scroll', handlePanelScroll, { capture: true, passive: true });
    gridEl.addEventListener('wheel', handleWheel, { passive: false });
    return () => {
      gridEl.removeEventListener('scroll', handlePanelScroll, { capture: true });
      gridEl.removeEventListener('wheel', handleWheel);
    };
  }, [enabled]);

  if (!enabled) {
    return (
      <div className={`grid grid-cols-1 gap-5 xl:grid-cols-12 ${className}`.trim()}>
        {children}
      </div>
    );
  }

  return (
    <div
      ref={gridRef}
      className={`grid grid-cols-1 gap-5 lg:grid-cols-12 lg:h-[calc(100dvh-1.5rem)] lg:items-stretch ${className}`.trim()}
    >
      {children}
    </div>
  );
}
