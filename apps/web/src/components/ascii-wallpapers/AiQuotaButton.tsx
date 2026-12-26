import { useAtomValue } from "@effect/atom-react";
import type { ServerProvider } from "@t3tools/contracts";
import { refreshUsageLimits } from "@t3tools/client-runtime/state/usage";
import { formatTokens, makeWindow } from "@t3tools/shared/usageFormat";
import {
  collectHttpQuotaSources,
  collectLimitAccounts,
  collectLimitPools,
  displayLimitWindows,
  remainingPercent,
  type LimitAccount,
  type LimitPool,
} from "@t3tools/shared/usageLimits";
import { formatResetsIn } from "@t3tools/shared/usageLimitsCopy";
import { useNavigate } from "@tanstack/react-router";
import { GaugeIcon, KeyRoundIcon, RefreshCwIcon, XIcon } from "lucide-react";
import { memo, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { environmentPresentations } from "../../state/presentation";
import { serverEnvironment } from "../../state/server";
import { useUsage } from "../../state/usage";
import { useAtomCommand } from "../../state/use-atom-command";
import { providerClients } from "../settings/providerDriverMeta";
import { UsageAccessDialog, type UsageAccessPrompt } from "../usage/UsageAccessDialog";
import { sortModelsByTokens } from "../usage/usageBreakdown";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { SidebarMenuButton, SidebarMenuItem } from "../ui/sidebar";
import { asciiWallpaperActions, useAsciiWallpaperState } from "./asciiWallpaperStore";

function quotaColor(pct: number | null): string {
  if (pct === null) return "var(--muted-foreground)";
  if (pct >= 50) return "#10b981"; // emerald-500
  if (pct >= 20) return "#f59e0b"; // amber-500
  return "#f43f5e"; // rose-500
}

function driverLabel(driver: ServerProvider["driver"]): string {
  return providerClients.get(driver)?.label ?? String(driver);
}

function accountTitle(account: LimitAccount): string {
  const base = account.displayName?.trim() || driverLabel(account.driver);
  return account.plan ? `${base} · ${account.plan}` : base;
}

function findPrimaryRemaining(
  pools: readonly LimitPool[],
  httpSources: ReturnType<typeof collectHttpQuotaSources>,
  preferredDriver: string | null,
): { pct: number | null; label: string | null } {
  const candidates: Array<{ pct: number; label: string; preferred: boolean }> = [];

  for (const pool of pools) {
    const isPref = preferredDriver !== null && String(pool.driver) === preferredDriver;
    for (const w of displayLimitWindows(pool)) {
      candidates.push({
        pct: Math.max(0, Math.min(100, Math.round(w.remainingPercent))),
        label: `${driverLabel(pool.driver)} · ${w.label}`,
        preferred: isPref,
      });
    }
  }
  for (const source of httpSources) {
    for (const acct of source.quotaAccounts ?? []) {
      for (const w of acct.windows) {
        candidates.push({
          pct: Math.max(0, Math.min(100, Math.round(remainingPercent(w)))),
          label: `${acct.label} · ${w.label}`,
          preferred: false,
        });
      }
    }
  }
  if (candidates.length === 0) return { pct: null, label: null };
  const preferredList = candidates.filter((c) => c.preferred);
  const poolToCheck = preferredList.length > 0 ? preferredList : candidates;
  const lowest = poolToCheck.reduce((min, cur) => (cur.pct < min.pct ? cur : min));
  return { pct: lowest.pct, label: lowest.label };
}

function QuotaRing({ pct }: { readonly pct: number | null }) {
  const r = 6;
  const c = 2 * Math.PI * r;
  const clamped = pct === null ? 0 : Math.max(0, Math.min(100, pct));
  const offset = c - (clamped / 100) * c;
  const stroke = quotaColor(pct);
  return (
    <svg width={16} height={16} viewBox="0 0 16 16" className="-rotate-90 shrink-0" aria-hidden="true">
      <circle cx={8} cy={8} r={r} fill="none" stroke="currentColor" strokeOpacity={0.2} strokeWidth={2} />
      {pct !== null ? (
        <circle
          cx={8}
          cy={8}
          r={r}
          fill="none"
          stroke={stroke}
          strokeWidth={2}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={offset}
        />
      ) : null}
    </svg>
  );
}

function QuotaBar({ pct }: { readonly pct: number }) {
  const clamped = Math.max(0, Math.min(100, Math.round(pct)));
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
      <div
        className="h-full rounded-full transition-all"
        style={{ width: `${clamped}%`, backgroundColor: quotaColor(clamped) }}
      />
    </div>
  );
}

function TokenChip({ label, value }: { readonly label: string; readonly value: number }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-md border border-border/60 bg-background/60 px-1.5 py-0.5 text-[10px] text-muted-foreground tabular-nums">
      <span className="font-medium text-foreground/80">{label}</span>
      <span>{formatTokens(value)}</span>
    </span>
  );
}

export interface AiQuotaHeaderButtonProps {
  readonly providerInstanceId?: string | null;
  readonly providerDriver?: string | null;
  readonly model?: string | null;
  readonly usedTokens?: number | null;
  readonly maxTokens?: number | null;
  readonly inputTokens?: number | null;
  readonly cachedInputTokens?: number | null;
  readonly outputTokens?: number | null;
}

export const AiQuotaThreadContextSync = memo(function AiQuotaThreadContextSync(
  props: AiQuotaHeaderButtonProps,
) {
  const {
    providerInstanceId,
    providerDriver,
    model,
    usedTokens,
    maxTokens,
    inputTokens,
    cachedInputTokens,
    outputTokens,
  } = props;

  useEffect(() => {
    asciiWallpaperActions.setThreadContext({
      providerInstanceId: providerInstanceId ?? null,
      providerDriver: providerDriver ?? null,
      model: model ?? null,
      usedTokens: usedTokens ?? null,
      maxTokens: maxTokens ?? null,
      inputTokens: inputTokens ?? null,
      cachedInputTokens: cachedInputTokens ?? null,
      outputTokens: outputTokens ?? null,
    });
  }, [
    providerInstanceId,
    providerDriver,
    model,
    usedTokens,
    maxTokens,
    inputTokens,
    cachedInputTokens,
    outputTokens,
  ]);

  return null;
});

function useAiQuotaTriggerData(props: AiQuotaHeaderButtonProps) {
  const {
    providerInstanceId,
    providerDriver,
    model,
    usedTokens,
    maxTokens,
    inputTokens,
    cachedInputTokens,
    outputTokens,
  } = props;

  const state = useAsciiWallpaperState();
  const presentationsWithProviders = useAtomValue(
    environmentPresentations.presentationsWithProvidersAtom,
  );
  const presentations = useAtomValue(environmentPresentations.presentationsAtom);
  const refreshProviders = useAtomCommand(serverEnvironment.refreshProviders, {
    reportFailure: false,
  });
  const [now, setNow] = useState(() => Date.now());

  // Sync active thread context into the shared store so Ctrl+Alt+Q / sidebar button know it too.
  useEffect(() => {
    if (
      providerInstanceId === undefined &&
      providerDriver === undefined &&
      model === undefined &&
      usedTokens === undefined &&
      maxTokens === undefined &&
      inputTokens === undefined &&
      cachedInputTokens === undefined &&
      outputTokens === undefined
    ) {
      return;
    }
    asciiWallpaperActions.setThreadContext({
      providerInstanceId: providerInstanceId ?? null,
      providerDriver: providerDriver ?? null,
      model: model ?? null,
      usedTokens: usedTokens ?? null,
      maxTokens: maxTokens ?? null,
      inputTokens: inputTokens ?? null,
      cachedInputTokens: cachedInputTokens ?? null,
      outputTokens: outputTokens ?? null,
    });
  }, [
    providerInstanceId,
    providerDriver,
    model,
    usedTokens,
    maxTokens,
    inputTokens,
    cachedInputTokens,
    outputTokens,
  ]);

  // Light silent auto-refresh every 60s when visible (respects 5-min cooldown inside refreshUsageLimits)
  useEffect(() => {
    if (!state.prefs.showQuotaButton) return;
    const runAuto = () => {
      setNow(Date.now());
      if (document.hidden) return;
      for (const [environmentId, presentation] of presentations) {
        if (presentation.connection.phase === "connected" && presentation.serverConfig !== null) {
          void refreshUsageLimits(
            environmentId,
            () =>
              refreshProviders({
                environmentId,
                input: { limitsOnly: true, fresh: false },
              }),
            true,
          ).catch(() => {});
        }
      }
    };
    const timer = window.setInterval(runAuto, 60_000);
    return () => window.clearInterval(timer);
  }, [presentations, refreshProviders, state.prefs.showQuotaButton]);

  const effectiveDriver =
    providerDriver !== undefined ? providerDriver : state.threadContext.providerDriver;
  const effectiveUsedTokens =
    usedTokens !== undefined ? usedTokens : state.threadContext.usedTokens;
  const effectiveMaxTokens =
    maxTokens !== undefined ? maxTokens : state.threadContext.maxTokens;

  const { pct, label } = useMemo(() => {
    const accounts = collectLimitAccounts(presentationsWithProviders);
    const pools = collectLimitPools(accounts, now);
    const httpSources = collectHttpQuotaSources(presentationsWithProviders);
    return findPrimaryRemaining(pools, httpSources, effectiveDriver ?? null);
  }, [presentationsWithProviders, effectiveDriver, now]);

  const activeUsedTokens =
    effectiveUsedTokens !== null && effectiveUsedTokens !== undefined && effectiveUsedTokens > 0
      ? effectiveUsedTokens
      : null;
  const activeMaxTokens =
    effectiveMaxTokens !== null && effectiveMaxTokens !== undefined && effectiveMaxTokens > 0
      ? effectiveMaxTokens
      : null;
  const contextRemainingPct =
    activeUsedTokens !== null && activeMaxTokens !== null
      ? Math.max(0, Math.min(100, Math.round(100 - (activeUsedTokens / activeMaxTokens) * 100)))
      : null;
  const ringPct = pct !== null ? pct : activeUsedTokens !== null ? contextRemainingPct : null;
  const displayText =
    pct !== null
      ? `${pct}%`
      : activeUsedTokens !== null
        ? formatTokens(activeUsedTokens)
        : "Token";
  const title =
    pct !== null
      ? label
        ? `Sisa Kuota AI: ${pct}% (${label}) · Ctrl+Alt+Q`
        : `Sisa Kuota AI: ${pct}% · Ctrl+Alt+Q`
      : activeUsedTokens !== null
        ? `Context thread: ${formatTokens(activeUsedTokens)}${
            activeMaxTokens !== null ? ` / ${formatTokens(activeMaxTokens)}` : ""
          } token · Ctrl+Alt+Q`
        : "Sisa Token & Kuota AI (Ctrl+Alt+Q)";

  return { state, ringPct, displayText, title };
}

export const AiQuotaHeaderButton = memo(function AiQuotaHeaderButton(
  props: AiQuotaHeaderButtonProps,
) {
  const { state, ringPct, displayText, title } = useAiQuotaTriggerData(props);
  if (!state.prefs.showQuotaButton) return null;

  return (
    <button
      type="button"
      data-ai-quota-trigger=""
      aria-haspopup="dialog"
      aria-expanded={state.quotaOpen}
      onClick={() => asciiWallpaperActions.toggleQuota()}
      title={title}
      className={`inline-flex h-7 shrink-0 items-center gap-1.5 rounded-md border px-2 text-xs font-medium transition [-webkit-app-region:no-drag] ${
        state.quotaOpen
          ? "border-primary/60 bg-primary/15 text-foreground"
          : "border-border/60 bg-card/60 text-foreground/90 hover:bg-accent hover:text-foreground"
      }`}
    >
      <QuotaRing pct={ringPct} />
      <span className="tabular-nums">{displayText}</span>
    </button>
  );
});

export const AiQuotaSidebarItem = memo(function AiQuotaSidebarItem() {
  const { state, ringPct, title } = useAiQuotaTriggerData({});
  if (!state.prefs.showQuotaButton) return null;

  return (
    <SidebarMenuItem className="shrink-0">
      <SharedTooltipTrigger
        label={title}
        render={
          <SidebarMenuButton
            aria-label={title}
            aria-haspopup="dialog"
            aria-expanded={state.quotaOpen}
            data-ai-quota-trigger=""
            isActive={state.quotaOpen}
            onClick={() => asciiWallpaperActions.toggleQuota()}
            size="icon"
          >
            {ringPct !== null ? <QuotaRing pct={ringPct} /> : <GaugeIcon className="size-4" />}
          </SidebarMenuButton>
        }
      />
    </SidebarMenuItem>
  );
});

export function AiQuotaPopover() {
  const state = useAsciiWallpaperState();
  if (!state.quotaOpen) return null;
  if (typeof document === "undefined") return null;
  return createPortal(<AiQuotaPopoverContent />, document.body);
}

function AiQuotaPopoverContent() {
  const state = useAsciiWallpaperState();
  const navigate = useNavigate();
  const presentations = useAtomValue(environmentPresentations.presentationsAtom);
  const presentationsWithProviders = useAtomValue(
    environmentPresentations.presentationsWithProvidersAtom,
  );
  const refreshProviders = useAtomCommand(serverEnvironment.refreshProviders, {
    reportFailure: false,
  });
  const [refreshing, setRefreshing] = useState(false);
  const refreshingRef = useRef(false);
  const [now, setNow] = useState(() => Date.now());
  const [days, setDays] = useState<1 | 7>(1);
  const [accessDialogPrompts, setAccessDialogPrompts] = useState<
    readonly UsageAccessPrompt[] | null
  >(null);

  const windowInput = useMemo(
    () => makeWindow(days, undefined, days === 1 ? "hour" : "day"),
    [days],
  );
  const usageView = useUsage(windowInput);

  const providerAccessPrompts = useMemo<readonly UsageAccessPrompt[]>(() => {
    const prompts: UsageAccessPrompt[] = [];
    for (const [environmentId, presentation] of presentationsWithProviders) {
      if (presentation.connection.phase !== "connected" || presentation.serverConfig === null) {
        continue;
      }
      for (const provider of presentation.serverConfig.providers) {
        if (provider.usageLimits?.needsUsageAccess !== true) continue;
        prompts.push({
          environmentId,
          environmentLabel: presentation.entry.target.label,
          instanceId: provider.instanceId,
          driver: provider.driver,
        });
      }
    }
    return prompts;
  }, [presentationsWithProviders]);

  const usageAccessPrompts = useMemo<readonly UsageAccessPrompt[]>(
    () =>
      usageView.selectedEnvironments.flatMap((environment) =>
        environment.accessRequests.map((request) => ({
          environmentId: environment.environmentId,
          environmentLabel: environment.label,
          instanceId: request.instanceId,
          driver: request.driver,
        })),
      ),
    [usageView.selectedEnvironments],
  );

  // One non-blocking automatic limits refresh per connected environment while the popover is open.
  const autoRefreshedRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    for (const [environmentId, presentation] of presentations) {
      if (presentation.connection.phase !== "connected" || presentation.serverConfig === null) {
        continue;
      }
      if (autoRefreshedRef.current.has(environmentId)) continue;
      autoRefreshedRef.current.add(environmentId);
      void refreshUsageLimits(
        environmentId,
        () =>
          refreshProviders({
            environmentId,
            input: { limitsOnly: true, fresh: false },
          }),
        true,
      ).catch(() => {});
    }
  }, [presentations, refreshProviders]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNow(Date.now());
    }, 60_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (accessDialogPrompts !== null) return;
      event.preventDefault();
      asciiWallpaperActions.setQuotaOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [accessDialogPrompts]);

  const handleRefresh = async () => {
    if (refreshingRef.current) return;
    refreshingRef.current = true;
    setRefreshing(true);
    try {
      const limitRefreshes = Array.from(presentations, ([environmentId, presentation]) => {
        if (presentation.connection.phase === "connected" && presentation.serverConfig !== null) {
          return refreshUsageLimits(
            environmentId,
            () =>
              refreshProviders({
                environmentId,
                input: { limitsOnly: true, fresh: true },
              }),
            false,
          );
        }
        return Promise.resolve();
      });
      await Promise.allSettled([...limitRefreshes, usageView.refresh()]);
      setNow(Date.now());
    } finally {
      refreshingRef.current = false;
      setRefreshing(false);
    }
  };

  const { pools, httpSources } = useMemo(() => {
    const accounts = collectLimitAccounts(presentationsWithProviders);
    return {
      pools: collectLimitPools(accounts, now),
      httpSources: collectHttpQuotaSources(presentationsWithProviders),
    };
  }, [presentationsWithProviders, now]);

  const merged = usageView.merged;
  const topModels = useMemo(() => sortModelsByTokens(merged.models).slice(0, 5), [merged.models]);

  // Native UsageAccessDialog portals at z-50 (dialog.tsx), below this popover's z-[95].
  // Suppress the popover chrome while it is open so the dialog is visible and interactive.
  if (accessDialogPrompts !== null) {
    return (
      <UsageAccessDialog
        prompts={accessDialogPrompts}
        onOpenChange={(open) => {
          if (!open) setAccessDialogPrompts(null);
        }}
      />
    );
  }

  const ctx = state.threadContext;
  const hasContext = ctx.usedTokens !== null;
  const ctxMaxTokens = ctx.maxTokens !== null && ctx.maxTokens > 0 ? ctx.maxTokens : null;
  const ctxUsedPct =
    ctx.usedTokens !== null && ctxMaxTokens !== null
      ? Math.max(0, Math.min(100, Math.round((ctx.usedTokens / ctxMaxTokens) * 100)))
      : null;
  const ctxRemainPct = ctxUsedPct !== null ? Math.max(0, 100 - ctxUsedPct) : null;
  const hasTokenMix =
    ctx.inputTokens !== null || ctx.cachedInputTokens !== null || ctx.outputTokens !== null;
  const hasAnyQuota = pools.length > 0 || httpSources.length > 0;
  const totalTokens = merged.totalTokens;

  return (
    <>
      <div
        className="fixed inset-0 z-[90]"
        onClick={() => asciiWallpaperActions.setQuotaOpen(false)}
        aria-hidden="true"
      />
      <div
        role="dialog"
        aria-modal="false"
        aria-label="Sisa Kuota & Token AI"
        className="fixed bottom-12 left-3 z-[95] flex max-h-[calc(100vh-5rem)] w-[360px] max-w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-xl border border-border bg-popover text-popover-foreground shadow-2xl [-webkit-app-region:no-drag]"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-2 border-b border-border/80 px-3.5 py-2.5">
          <div className="flex items-center gap-2">
            <GaugeIcon className="size-4 text-primary" />
            <h3 className="text-sm font-semibold">Sisa Kuota &amp; Token AI</h3>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => void handleRefresh()}
              disabled={refreshing}
              title="Refresh kuota & pemakaian"
              aria-label="Refresh kuota & pemakaian"
              className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground transition hover:bg-accent hover:text-foreground disabled:opacity-50"
            >
              <RefreshCwIcon className={`size-3.5 ${refreshing ? "animate-spin" : ""}`} />
            </button>
            <button
              type="button"
              onClick={() => asciiWallpaperActions.setQuotaOpen(false)}
              title="Tutup (Esc)"
              aria-label="Tutup"
              className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground transition hover:bg-accent hover:text-foreground"
            >
              <XIcon className="size-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex flex-1 flex-col gap-3.5 overflow-y-auto px-3.5 py-3 text-xs">
          {/* Section 1: Active Thread Context */}
          <section className="flex flex-col gap-2">
            <h4 className="text-[10px] font-semibold tracking-wide text-muted-foreground uppercase">
              Context Thread Aktif
            </h4>
            {hasContext ? (
              <div className="flex flex-col gap-1.5 rounded-lg border border-border/70 bg-background/55 p-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate font-medium text-foreground">
                    {ctx.model ? ctx.model : "Thread ini"}
                  </span>
                  {ctxRemainPct !== null ? (
                    <span
                      className="shrink-0 font-semibold tabular-nums"
                      style={{ color: quotaColor(ctxRemainPct) }}
                    >
                      {ctxRemainPct}% tersisa
                    </span>
                  ) : null}
                </div>
                {ctxMaxTokens !== null && ctxRemainPct !== null ? (
                  <>
                    <QuotaBar pct={ctxRemainPct} />
                    <div className="flex justify-between gap-2 text-[11px] text-muted-foreground tabular-nums">
                      <span>
                        Terpakai: {formatTokens(ctx.usedTokens ?? 0)} / {formatTokens(ctxMaxTokens)}
                      </span>
                      <span>
                        Sisa: {formatTokens(Math.max(0, ctxMaxTokens - (ctx.usedTokens ?? 0)))}
                      </span>
                    </div>
                  </>
                ) : (
                  <span className="text-[11px] text-muted-foreground tabular-nums">
                    Terpakai: {formatTokens(ctx.usedTokens ?? 0)}
                  </span>
                )}
                {hasTokenMix ? (
                  <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                    {ctx.inputTokens !== null ? (
                      <TokenChip label="In" value={ctx.inputTokens} />
                    ) : null}
                    {ctx.cachedInputTokens !== null ? (
                      <TokenChip label="Cache" value={ctx.cachedInputTokens} />
                    ) : null}
                    {ctx.outputTokens !== null ? (
                      <TokenChip label="Out" value={ctx.outputTokens} />
                    ) : null}
                  </div>
                ) : null}
              </div>
            ) : (
              <div className="rounded-lg border border-dashed border-border/70 bg-background/40 px-2.5 py-2 text-[11px] text-muted-foreground">
                Belum ada context thread aktif yang terbaca.
              </div>
            )}
          </section>

          {/* Section 2: Subscription Quotas */}
          <section className="flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-[10px] font-semibold tracking-wide text-muted-foreground uppercase">
                Sisa Kuota Model AI
              </h4>
              {hasAnyQuota ? (
                <span className="text-[10px] text-muted-foreground">Subscription limits</span>
              ) : null}
            </div>

            {providerAccessPrompts.length > 0 ? (
              <div className="flex flex-col gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-2.5">
                <div className="flex items-start gap-2">
                  <KeyRoundIcon className="mt-0.5 size-3.5 shrink-0 text-amber-500" aria-hidden="true" />
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <span className="font-medium text-foreground">
                      Izin baca usage belum aktif
                    </span>
                    <span className="text-[11px] leading-snug text-muted-foreground">
                      {providerAccessPrompts.length} provider memerlukan izin usage access agar
                      kuota bisa dibaca.
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setAccessDialogPrompts(providerAccessPrompts)}
                  className="inline-flex h-7 items-center justify-center gap-1.5 rounded-md bg-primary px-2.5 text-[11px] font-medium text-primary-foreground transition hover:bg-primary/90"
                >
                  <KeyRoundIcon className="size-3" aria-hidden="true" />
                  <span>Aktifkan Izin Usage</span>
                </button>
              </div>
            ) : null}

            {hasAnyQuota ? (
              <div className="flex flex-col gap-2">
                {pools.map((pool) => {
                  const windows = displayLimitWindows(pool);
                  const poolAccounts = pool.accounts;
                  return (
                    <section
                      key={pool.driver}
                      className="flex flex-col gap-2 rounded-lg border border-border/70 bg-background/55 p-2.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-foreground">
                          {driverLabel(pool.driver)}
                        </span>
                        <span className="text-[10px] text-muted-foreground">
                          {poolAccounts.length} akun
                        </span>
                      </div>

                      {windows.length > 0 ? (
                        windows.map((w) => {
                          const rem = Math.max(0, Math.min(100, Math.round(w.remainingPercent)));
                          const color = quotaColor(rem);
                          const resetWindow = w.resets[0]?.member.window;
                          const resetText = resetWindow
                            ? formatResetsIn(resetWindow, now)
                            : null;
                          return (
                            <div key={`${w.kind}:${w.id}`} className="flex flex-col gap-1">
                              <div className="flex items-center justify-between gap-2">
                                <span className="truncate font-medium text-foreground/90">
                                  {w.label}
                                </span>
                                <span
                                  className="shrink-0 font-semibold tabular-nums"
                                  style={{ color }}
                                >
                                  {rem}% tersisa
                                </span>
                              </div>
                              <QuotaBar pct={rem} />
                              {resetText ? (
                                <span className="text-[10px] text-muted-foreground">
                                  {resetText}
                                </span>
                              ) : null}
                            </div>
                          );
                        })
                      ) : (
                        <span className="text-[11px] text-muted-foreground">
                          Belum ada window kuota untuk provider ini.
                        </span>
                      )}

                      {poolAccounts.length > 1 ? (
                        <div className="flex flex-col gap-1 border-t border-border/50 pt-1.5 text-[10px] text-muted-foreground">
                          {poolAccounts.map((acct) => (
                            <div key={acct.key} className="flex justify-between gap-2">
                              <span className="truncate">{accountTitle(acct)}</span>
                              <span className="shrink-0 tabular-nums">
                                {acct.limits.windows.length} window
                              </span>
                            </div>
                          ))}
                        </div>
                      ) : null}
                    </section>
                  );
                })}

                {httpSources.map((source) => (
                  <section
                    key={source.key}
                    className="flex flex-col gap-2 rounded-lg border border-border/70 bg-background/55 p-2.5"
                  >
                    <span className="text-xs font-semibold text-foreground">{source.label}</span>
                    {(source.quotaAccounts ?? []).map((acct) => (
                      <div key={acct.id} className="flex flex-col gap-1.5">
                        <span className="text-[11px] font-medium text-muted-foreground">
                          {acct.label}
                        </span>
                        {acct.windows.map((w) => {
                          const rem = Math.max(0, Math.min(100, Math.round(remainingPercent(w))));
                          const color = quotaColor(rem);
                          const resetText = formatResetsIn(w, now);
                          return (
                            <div key={`${w.kind}:${w.id}`} className="flex flex-col gap-1">
                              <div className="flex items-center justify-between gap-2">
                                <span className="truncate">{w.label}</span>
                                <span
                                  className="shrink-0 font-semibold tabular-nums"
                                  style={{ color }}
                                >
                                  {rem}% tersisa
                                </span>
                              </div>
                              <QuotaBar pct={rem} />
                              {resetText ? (
                                <span className="text-[10px] text-muted-foreground">
                                  {resetText}
                                </span>
                              ) : null}
                            </div>
                          );
                        })}
                      </div>
                    ))}
                  </section>
                ))}
              </div>
            ) : providerAccessPrompts.length === 0 ? (
              <div className="flex flex-col gap-2 rounded-lg border border-border/70 bg-background/55 p-3 text-center">
                <p className="text-xs font-medium text-foreground">
                  Belum ada data kuota AI yang terbaca
                </p>
                <p className="text-[11px] text-muted-foreground">
                  Pastikan izin <strong>Usage access</strong> sudah diaktifkan di{" "}
                  <strong>Settings → Providers</strong>, lalu tekan Refresh.
                </p>
                <div className="mt-1 flex items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleRefresh()}
                    className="inline-flex h-7 items-center gap-1 rounded-md bg-primary px-2.5 text-[11px] font-medium text-primary-foreground"
                  >
                    <RefreshCwIcon className={`size-3 ${refreshing ? "animate-spin" : ""}`} />
                    <span>Refresh</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      asciiWallpaperActions.setQuotaOpen(false);
                      void navigate({ to: "/settings/providers" });
                    }}
                    className="inline-flex h-7 items-center rounded-md border border-border px-2.5 text-[11px] font-medium hover:bg-accent"
                  >
                    Buka Providers
                  </button>
                </div>
              </div>
            ) : (
              <p className="rounded-lg border border-dashed border-border/70 bg-background/40 px-2.5 py-2 text-[11px] text-muted-foreground">
                Setelah izin diberikan, tekan Refresh untuk membaca kuota.
              </p>
            )}
          </section>

          {/* Section 3: Token Usage */}
          <section className="flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-[10px] font-semibold tracking-wide text-muted-foreground uppercase">
                Pemakaian Token AI
              </h4>
              <div className="inline-flex items-center gap-0.5 rounded-md border border-border/70 bg-background/60 p-0.5">
                {([1, 7] as const).map((value) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={days === value}
                    onClick={() => setDays(value)}
                    className={`h-5 rounded px-1.5 text-[10px] font-medium transition ${
                      days === value
                        ? "bg-primary text-primary-foreground"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {value === 1 ? "24j" : "7h"}
                  </button>
                ))}
              </div>
            </div>

            {usageView.isPending ? (
              <div className="flex flex-col gap-2 rounded-lg border border-border/70 bg-background/55 p-3">
                <div className="h-5 w-24 animate-pulse rounded bg-muted" />
                <div className="flex gap-1.5">
                  <div className="h-4 w-16 animate-pulse rounded bg-muted" />
                  <div className="h-4 w-16 animate-pulse rounded bg-muted" />
                  <div className="h-4 w-16 animate-pulse rounded bg-muted" />
                </div>
                <span className="text-[11px] text-muted-foreground">Memuat pemakaian token…</span>
              </div>
            ) : (
              <div className="flex flex-col gap-2 rounded-lg border border-border/70 bg-background/55 p-2.5">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-[11px] text-muted-foreground">
                    Total token {days === 1 ? "24 jam" : "7 hari"} terakhir
                  </span>
                  <span className="text-sm font-semibold text-foreground tabular-nums">
                    {formatTokens(totalTokens)}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <TokenChip label="Input" value={merged.uncachedInputTokens} />
                  <TokenChip label="Cached" value={merged.cachedInputTokens} />
                  <TokenChip label="Output" value={merged.outputTokens} />
                </div>

                {topModels.length > 0 && totalTokens > 0 ? (
                  <div className="flex flex-col gap-1 border-t border-border/50 pt-2">
                    <span className="text-[10px] font-medium tracking-wide text-muted-foreground uppercase">
                      Model teratas
                    </span>
                    {topModels.map((model) => (
                      <div
                        key={`${model.provider}:${model.model}`}
                        className="flex items-center justify-between gap-2"
                      >
                        <span
                          className="truncate text-[11px] text-foreground/90"
                          title={model.model}
                        >
                          {model.model}
                        </span>
                        <span className="shrink-0 text-[11px] text-muted-foreground tabular-nums">
                          {formatTokens(model.totalTokens)}
                          {model.tokenShare > 0
                            ? ` · ${Math.round(model.tokenShare * 100)}%`
                            : ""}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : null}

                {usageAccessPrompts.length > 0 ? (
                  <div className="flex flex-col gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 p-2">
                    <span className="text-[11px] leading-snug text-muted-foreground">
                      Ada {usageAccessPrompts.length} provider yang belum diizinkan dibaca pemakaian
                      tokennya.
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setAccessDialogPrompts(usageAccessPrompts)}
                        className="inline-flex h-6 items-center rounded-md bg-primary px-2 text-[10px] font-medium text-primary-foreground transition hover:bg-primary/90"
                      >
                        Aktifkan Izin Usage
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          asciiWallpaperActions.setQuotaOpen(false);
                          void navigate({ to: "/usage" });
                        }}
                        className="inline-flex h-6 items-center rounded-md border border-border px-2 text-[10px] font-medium hover:bg-accent"
                      >
                        Buka Usage
                      </button>
                    </div>
                  </div>
                ) : totalTokens === 0 ? (
                  <div className="flex flex-col gap-2 rounded-md border border-border/60 bg-background/50 p-2">
                    <span className="text-[11px] leading-snug text-muted-foreground">
                      Belum ada pemakaian token pada periode ini. Pastikan environment terhubung
                      dan izin usage aktif.
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          asciiWallpaperActions.setQuotaOpen(false);
                          void navigate({ to: "/usage" });
                        }}
                        className="inline-flex h-6 items-center rounded-md bg-primary px-2 text-[10px] font-medium text-primary-foreground transition hover:bg-primary/90"
                      >
                        Buka Usage
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          asciiWallpaperActions.setQuotaOpen(false);
                          void navigate({ to: "/settings/providers" });
                        }}
                        className="inline-flex h-6 items-center rounded-md border border-border px-2 text-[10px] font-medium hover:bg-accent"
                      >
                        Buka Providers
                      </button>
                    </div>
                  </div>
                ) : null}
              </div>
            )}
          </section>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-border/80 px-3.5 py-2">
          <span className="text-[10px] text-muted-foreground">Shortcut: Ctrl+Alt+Q</span>
          <button
            type="button"
            onClick={() => {
              asciiWallpaperActions.setQuotaOpen(false);
              void navigate({ to: "/usage" });
            }}
            className="inline-flex items-center gap-1 text-[11px] font-medium text-primary hover:underline"
          >
            Usage Lengkap →
          </button>
        </div>
      </div>
    </>
  );
}
