import { useLocation } from "@tanstack/react-router";
import { useEffect } from "react";

import { AiQuotaHeaderButton, AiQuotaPopover } from "./AiQuotaButton";
import { AsciiWallpaperCanvas } from "./AsciiWallpaperCanvas";
import { AsciiWallpaperDrawer } from "./AsciiWallpaperDrawer";
import { AsciiWallpaperHeaderButton } from "./AsciiWallpaperHeaderButton";
import {
  asciiWallpaperActions,
  getActiveAsciiTheme,
  useAsciiWallpaperState,
} from "./asciiWallpaperStore";
import { applyAsciiWallpaperStyle } from "./asciiWallpaperStyles";

function isNonChatRoute(pathname: string): boolean {
  return pathname.startsWith("/welcome");
}

export function AsciiWallpaperHost() {
  const state = useAsciiWallpaperState();
  const activeTheme = getActiveAsciiTheme(state);
  const pathname = useLocation({ select: (location) => location.pathname });
  const showFloatingFallback = isNonChatRoute(pathname);

  useEffect(() => {
    void asciiWallpaperActions.hydrateCustomMedia();
  }, []);

  useEffect(() => {
    applyAsciiWallpaperStyle(activeTheme, state.prefs.scrim, state.prefs.recolor);
  }, [activeTheme, state.prefs.scrim, state.prefs.recolor]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.repeat || event.isComposing) return;
      if (!(event.ctrlKey || event.metaKey) || !event.altKey || event.shiftKey) return;
      const key = event.key.toLowerCase();
      if (key === "w") {
        event.preventDefault();
        asciiWallpaperActions.togglePicker();
      } else if (key === "q") {
        event.preventDefault();
        asciiWallpaperActions.toggleQuota();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  return (
    <>
      <AsciiWallpaperCanvas />
      <AsciiWallpaperDrawer />
      <AiQuotaPopover />
      {showFloatingFallback ? (
        <div
          data-ascii-fallback-pill=""
          className="fixed right-3 bottom-3 z-40 flex items-center gap-1 rounded-lg border border-border/70 bg-popover/95 p-1 shadow-lg [-webkit-app-region:no-drag]"
        >
          <AiQuotaHeaderButton />
          <AsciiWallpaperHeaderButton />
        </div>
      ) : null}
    </>
  );
}
