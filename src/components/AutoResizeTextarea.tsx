import React, { forwardRef, useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import { computeAutoResizeHeight } from '../utils/autoResizeUtils';

export interface AutoResizeTextareaProps
  extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  /** Minimum pixel height before expanding (default: derived from rows or 38px) */
  minHeight?: number;
  /** Maximum pixel height before scrolling vertically (default: 320px) */
  maxHeight?: number;
  /** When true, pressing Enter without Shift triggers onEnterSubmit instead of inserting a newline */
  submitOnEnter?: boolean;
  onEnterSubmit?: () => void;
}

/**
 * Drop-in flexible text input that wraps text and automatically expands vertically
 * to match the proportions of what the user types, preventing horizontal cutoff.
 */
export const AutoResizeTextarea = forwardRef<HTMLTextAreaElement, AutoResizeTextareaProps>(
  (
    {
      minHeight,
      maxHeight = 320,
      submitOnEnter = false,
      onEnterSubmit,
      className = '',
      style,
      rows = 1,
      value,
      defaultValue,
      onChange,
      onKeyDown,
      ...rest
    },
    forwardedRef
  ) => {
    const innerRef = useRef<HTMLTextAreaElement | null>(null);

    const setCombinedRef = useCallback(
      (node: HTMLTextAreaElement | null) => {
        innerRef.current = node;
        if (typeof forwardedRef === 'function') {
          forwardedRef(node);
        } else if (forwardedRef) {
          forwardedRef.current = node;
        }
      },
      [forwardedRef]
    );

    const effectiveMinHeight = minHeight ?? Math.max(32, rows * 22 + 12);

    const syncHeight = useCallback(() => {
      const el = innerRef.current;
      if (!el) return;
      el.style.height = 'auto';
      let requiredMinHeight = effectiveMinHeight;
      const currentVal = String(el.value ?? '');
      const placeholderText = typeof rest.placeholder === 'string' ? rest.placeholder.trim() : '';
      if (!currentVal && placeholderText && el.clientWidth > 40 && typeof window !== 'undefined') {
        const cs = window.getComputedStyle(el);
        const padLeft = parseFloat(cs.paddingLeft) || 0;
        const padRight = parseFloat(cs.paddingRight) || 0;
        const padTop = parseFloat(cs.paddingTop) || 0;
        const padBottom = parseFloat(cs.paddingBottom) || 0;
        const fontSize = parseFloat(cs.fontSize) || 14;
        const parsedLineHeight = parseFloat(cs.lineHeight);
        const lineHeight = Number.isFinite(parsedLineHeight) ? parsedLineHeight : fontSize * 1.4;
        const innerWidth = Math.max(60, el.clientWidth - padLeft - padRight);
        const avgCharWidth = fontSize * 0.56;
        const charsPerLine = Math.max(8, Math.floor(innerWidth / avgCharWidth));
        const wrappedLines = Math.max(
          1,
          placeholderText.split('\n').reduce((sum, seg) => sum + Math.max(1, Math.ceil(seg.length / charsPerLine)), 0)
        );
        const placeholderHeight = Math.ceil(wrappedLines * lineHeight + padTop + padBottom + 2);
        if (placeholderHeight > requiredMinHeight) {
          requiredMinHeight = Math.min(maxHeight, placeholderHeight);
        }
      }
      const { heightPx, overflowY } = computeAutoResizeHeight({
        scrollHeight: el.scrollHeight,
        minHeight: requiredMinHeight,
        maxHeight,
      });
      el.style.height = `${heightPx}px`;
      el.style.overflowY = overflowY;
    }, [effectiveMinHeight, maxHeight, rest.placeholder]);

    useLayoutEffect(() => {
      syncHeight();
    }, [value, defaultValue, rest.placeholder, syncHeight]);

    useEffect(() => {
      const el = innerRef.current;
      if (!el || typeof ResizeObserver === 'undefined') return;
      let rafId = 0;
      let lastWidth = el.clientWidth;
      const observer = new ResizeObserver((entries) => {
        const entryWidth = entries[0]?.contentRect?.width ?? el.clientWidth;
        if (Math.abs(entryWidth - lastWidth) < 0.5) {
          return;
        }
        lastWidth = entryWidth;
        if (rafId) cancelAnimationFrame(rafId);
        rafId = requestAnimationFrame(() => {
          rafId = 0;
          syncHeight();
        });
      });
      observer.observe(el);
      return () => {
        if (rafId) cancelAnimationFrame(rafId);
        observer.disconnect();
      };
    }, [syncHeight]);

    const handleChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
      onChange?.(e);
      requestAnimationFrame(syncHeight);
    };

    const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
      if (submitOnEnter && e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
        e.preventDefault();
        onEnterSubmit?.();
        return;
      }
      onKeyDown?.(e);
    };

    return (
      <textarea
        ref={setCombinedRef}
        rows={rows}
        value={value}
        defaultValue={defaultValue}
        onChange={handleChange}
        onKeyDown={handleKeyDown}
        className={`resize-none whitespace-pre-wrap break-words overflow-x-hidden ${className}`}
        style={{
          minHeight: `${effectiveMinHeight}px`,
          ...style,
        }}
        {...rest}
      />
    );
  }
);

AutoResizeTextarea.displayName = 'AutoResizeTextarea';
