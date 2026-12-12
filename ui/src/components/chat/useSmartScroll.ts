import React, { useEffect, useRef, useState } from 'react';

export function useSmartScroll(autoScrollDeps: unknown[], resetKey?: string | null) {
  const containerRef = useRef<HTMLDivElement>(null);
  const shouldAutoScrollRef = useRef(true);
  const isProgrammaticScrollRef = useRef(false);
  const scrollTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const touchStartRef = useRef<number | null>(null);
  const [isAtBottom, setIsAtBottom] = useState(true);

  const scrollToBottom = (smooth = false) => {
    shouldAutoScrollRef.current = true;
    setIsAtBottom(true);
    const el = containerRef.current;
    if (!el) return;

    if (smooth) {
      isProgrammaticScrollRef.current = true;
      el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
      if (scrollTimeoutRef.current) clearTimeout(scrollTimeoutRef.current);
      scrollTimeoutRef.current = setTimeout(() => {
        isProgrammaticScrollRef.current = false;
      }, 500);
    } else {
      isProgrammaticScrollRef.current = false;
      el.scrollTop = el.scrollHeight;
    }
  };

  const handleScroll = () => {
    if (isProgrammaticScrollRef.current) return;
    const el = containerRef.current;
    if (!el) return;
    const distanceToBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const atBottom = distanceToBottom <= 100;
    setIsAtBottom(atBottom);
    shouldAutoScrollRef.current = atBottom;
  };

  const handleWheel = (e: React.WheelEvent) => {
    if (e.deltaY < 0) {
      isProgrammaticScrollRef.current = false;
      shouldAutoScrollRef.current = false;
      setIsAtBottom(false);
    }
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    touchStartRef.current = e.touches[0].clientY;
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (touchStartRef.current !== null && e.touches[0].clientY - touchStartRef.current > 5) {
      isProgrammaticScrollRef.current = false;
      shouldAutoScrollRef.current = false;
      setIsAtBottom(false);
    }
  };

  useEffect(() => {
    shouldAutoScrollRef.current = true;
    setIsAtBottom(true);
  }, [resetKey]);

  useEffect(() => {
    return () => {
      if (scrollTimeoutRef.current) clearTimeout(scrollTimeoutRef.current);
    };
  }, []);

  useEffect(() => {
    if (shouldAutoScrollRef.current && containerRef.current) {
      containerRef.current.scrollTop = containerRef.current.scrollHeight;
    }
  }, autoScrollDeps);

  return {
    containerRef,
    isAtBottom,
    scrollToBottom,
    handleScroll,
    handleWheel,
    handleTouchStart,
    handleTouchMove,
  };
}
