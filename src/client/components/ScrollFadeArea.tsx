import React, { useCallback, useEffect, useRef, useState } from "react";

interface ScrollFadeAreaProps {
  children: React.ReactNode;
  className?: string;
  scrollClassName?: string;
}

/**
 * Scrollable container with smooth top & bottom fade-in/fade-out gradient masks.
 * Keeps content cleanly clipped inside its scroll viewport without leaking under
 * fixed modal headers or footers.
 */
export const ScrollFadeArea: React.FC<ScrollFadeAreaProps> = ({
  children,
  className = "",
  scrollClassName = "",
}) => {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [showTop, setShowTop] = useState(false);
  const [showBottom, setShowBottom] = useState(false);

  const updateFades = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const { scrollTop, clientHeight, scrollHeight } = el;
    setShowTop(scrollTop > 2);
    setShowBottom(scrollTop + clientHeight < scrollHeight - 2);
  }, []);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    updateFades();

    const ro = new ResizeObserver(() => updateFades());
    ro.observe(el);
    if (el.firstElementChild) {
      ro.observe(el.firstElementChild);
    }

    const mo = new MutationObserver(() => updateFades());
    mo.observe(el, { childList: true, subtree: true });

    return () => {
      ro.disconnect();
      mo.disconnect();
    };
  }, [updateFades]);

  return (
    <div className={`relative min-h-0 flex flex-col ${className}`}>
      <div
        ref={scrollRef}
        onScroll={updateFades}
        className={`flex-1 min-h-0 overflow-y-auto overscroll-contain ${scrollClassName}`}
      >
        {children}
      </div>

      {/* Top fade mask */}
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute inset-x-0 top-0 z-10 h-7 bg-gradient-to-b from-white via-white/80 to-transparent transition-opacity duration-200 ${
          showTop ? "opacity-100" : "opacity-0"
        }`}
      />

      {/* Bottom fade mask */}
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute inset-x-0 bottom-0 z-10 h-7 bg-gradient-to-t from-white via-white/80 to-transparent transition-opacity duration-200 ${
          showBottom ? "opacity-100" : "opacity-0"
        }`}
      />
    </div>
  );
};
