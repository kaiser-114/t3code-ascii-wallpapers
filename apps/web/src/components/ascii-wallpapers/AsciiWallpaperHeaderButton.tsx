import { SparklesIcon } from "lucide-react";

import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { SidebarMenuButton, SidebarMenuItem } from "../ui/sidebar";
import {
  asciiWallpaperActions,
  getActiveAsciiTheme,
  useAsciiWallpaperState,
} from "./asciiWallpaperStore";

export function AsciiWallpaperHeaderButton({
  showLabel = false,
  className = "",
}: {
  readonly showLabel?: boolean;
  readonly className?: string;
}) {
  const state = useAsciiWallpaperState();
  const active = getActiveAsciiTheme(state);

  return (
    <button
      type="button"
      data-ascii-wallpaper-trigger=""
      aria-label="ASCII Wallpapers"
      onClick={() => asciiWallpaperActions.togglePicker()}
      title={
        active
          ? `ASCII Wallpapers: ${active.name} (Ctrl+Alt+W)`
          : "ASCII Wallpapers: Off (Ctrl+Alt+W)"
      }
      className={`inline-flex h-7 shrink-0 items-center ${
        showLabel ? "gap-1.5" : "gap-1"
      } rounded-md border px-2 transition [-webkit-app-region:no-drag] ${
        state.pickerOpen
          ? "border-primary/60 bg-primary/15 text-foreground"
          : "border-border/60 bg-card/60 text-muted-foreground hover:bg-accent hover:text-foreground"
      } ${className}`}
    >
      <SparklesIcon
        className="size-3.5 shrink-0"
        style={active ? { color: active.accent } : undefined}
      />
      {showLabel ? (
        <span className="min-w-0 flex-1 truncate text-left text-xs font-medium">
          {active ? active.name : "Wallpapers"}
        </span>
      ) : null}
      <span
        aria-hidden="true"
        className={`size-1.5 shrink-0 rounded-full ${active ? "" : "bg-muted-foreground/40"}`}
        style={active ? { backgroundColor: active.accent } : undefined}
      />
    </button>
  );
}

export function AsciiWallpaperSidebarItem() {
  const state = useAsciiWallpaperState();
  const active = getActiveAsciiTheme(state);
  const label = active
    ? `ASCII Wallpapers: ${active.name} (Ctrl+Alt+W)`
    : "ASCII Wallpapers: Off (Ctrl+Alt+W)";

  return (
    <SidebarMenuItem className="shrink-0">
      <SharedTooltipTrigger
        label={label}
        render={
          <SidebarMenuButton
            aria-label="ASCII Wallpapers"
            data-ascii-wallpaper-trigger=""
            isActive={state.pickerOpen}
            onClick={() => asciiWallpaperActions.togglePicker()}
            size="icon"
          >
            <SparklesIcon
              className="size-4"
              style={active ? { color: active.accent } : undefined}
            />
          </SidebarMenuButton>
        }
      />
    </SidebarMenuItem>
  );
}
