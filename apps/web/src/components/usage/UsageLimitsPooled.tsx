import {
  CHATGPT_USAGE_URL,
  collectHttpQuotaSources,
  collectLimitAccounts,
  collectLimitPools,
  displayLimitWindows,
  type LimitAccount,
  type LimitPace,
  type LimitPool,
  type LimitPoolMember,
  type LimitPoolWindow,
  paceRemainingPercent,
  remainingPercent,
  usageLimitDisplayPercent,
  type ResetCreditChoice,
} from "@t3tools/shared/usageLimits";
import { T, Var, useGT, useMessages, plural, part } from "gt-react";
import type { Popover as PopoverPrimitive } from "@base-ui/react/popover";
import { normalizeProviderAccentColor } from "@t3tools/client-runtime/state/provider-instance-display";
import {
  AlertTriangleIcon,
  CalendarRangeIcon,
  ClockIcon,
  ExternalLinkIcon,
  GaugeIcon,
  InfoIcon,
  RotateCcwIcon,
  TicketIcon,
  TrendingDownIcon,
  TrendingUpIcon,
  ZapIcon,
} from "lucide-react";
import {
  createContext,
  Fragment,
  type ReactNode,
  type RefObject,
  use,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import { ensureLocalApi } from "../../localApi";
import { useClientSettings, usePrimarySettings } from "../../hooks/useSettings";
import { cn } from "../../lib/utils";
import { formatUpcomingTimestamp } from "../../timestampFormat";
import { ProviderInstanceIcon } from "../chat/ProviderInstanceIcon";
import { providerClients } from "../settings/providerDriverMeta";
import { RedactedSensitiveText } from "../settings/RedactedSensitiveText";
import { Button } from "../ui/button";
import { OpenAI } from "../Icons";
import { Alert, AlertTitle } from "../ui/alert";
import { Popover, PopoverCreateHandle, PopoverPopup, PopoverTrigger } from "../ui/popover";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { ResetCreditDialog, barColor, usePaceMark, useResetCredit } from "./UsageLimits";
import {
  collectExternalUsageLinks,
  collectLimitNotices,
  cursorUsageWindowDetails,
  formatDuration,
  formatResetsIn,
  resetCreditChoices,
} from "@t3tools/shared/usageLimitsCopy";

type QuotaTier = "healthy" | "moderate" | "critical";

interface QuotaVisualStyle {
  readonly tier: QuotaTier;
  readonly accent: string;
  readonly barGradient: string;
  readonly topHairline: string;
  readonly textClass: string;
  readonly badgeClass: string;
  readonly statusLabel: string;
}

function quotaStyle(remaining: number): QuotaVisualStyle {
  if (remaining >= 60) {
    return {
      tier: "healthy",
      accent: "#10b981",
      barGradient: "linear-gradient(90deg, #059669 0%, #10b981 55%, #34d399 100%)",
      topHairline: "linear-gradient(90deg, rgba(16,185,129,0.85), rgba(52,211,153,0.4), transparent)",
      textClass: "text-emerald-600 dark:text-emerald-300",
      badgeClass: "border-emerald-500/35 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
      statusLabel: "Healthy",
    };
  }
  if (remaining >= 25) {
    return {
      tier: "moderate",
      accent: "#f59e0b",
      barGradient: "linear-gradient(90deg, #d97706 0%, #f59e0b 55%, #fbbf24 100%)",
      topHairline: "linear-gradient(90deg, rgba(245,158,11,0.85), rgba(251,191,36,0.4), transparent)",
      textClass: "text-amber-600 dark:text-amber-300",
      badgeClass: "border-amber-500/35 bg-amber-500/15 text-amber-700 dark:text-amber-300",
      statusLabel: "Moderate",
    };
  }
  return {
    tier: "critical",
    accent: "#f43f5e",
    barGradient: "linear-gradient(90deg, #e11d48 0%, #f43f5e 55%, #fb7185 100%)",
    topHairline: "linear-gradient(90deg, rgba(244,63,94,0.9), rgba(251,113,133,0.4), transparent)",
    textClass: "text-rose-600 dark:text-rose-300",
    badgeClass: "border-rose-500/35 bg-rose-500/15 text-rose-700 dark:text-rose-300",
    statusLabel: "Low",
  };
}

function splitWindowLabel(raw: string): { readonly title: string; readonly badge: string | null } {
  const parts = raw.split(" · ");
  if (parts.length < 2) return { title: raw, badge: null };
  const title = parts.slice(0, -1).join(" · ");
  const badge = parts[parts.length - 1] ?? null;
  return { title, badge };
}

function isShortWindow(window: { readonly kind: string; readonly label: string }): boolean {
  const hay = `${window.kind} ${window.label}`.toLowerCase();
  return (
    hay.includes("5-hour") ||
    hay.includes("5 hour") ||
    hay.includes("hour") ||
    hay.includes("session") ||
    hay.includes("daily") ||
    hay.includes("24h")
  );
}

function QuotaDonut({
  pct,
  accent,
  size = 44,
  strokeWidth = 4,
  center,
}: {
  readonly pct: number;
  readonly accent: string;
  readonly size?: number;
  readonly strokeWidth?: number;
  readonly center?: ReactNode;
}) {
  const clamped = Math.max(0, Math.min(100, pct));
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (clamped / 100) * circumference;

  return (
    <div
      className="relative inline-flex shrink-0 items-center justify-center"
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="currentColor"
          strokeOpacity={0.14}
          strokeWidth={strokeWidth}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={accent}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          className="transition-[stroke-dashoffset] duration-300 ease-out"
          style={{ filter: `drop-shadow(0 0 4px ${accent}55)` }}
        />
      </svg>
      {center ? (
        <div className="absolute inset-0 flex items-center justify-center">{center}</div>
      ) : null}
    </div>
  );
}

const PACE_BADGE_META: Record<
  LimitPace,
  {
    readonly label: string;
    readonly tooltip: string;
    readonly className: string;
    readonly icon: typeof GaugeIcon;
  }
> = {
  under: {
    label: "Under pace",
    tooltip: "Under pace: headroom left for the rest of the window",
    className: "border-emerald-500/35 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300",
    icon: TrendingDownIcon,
  },
  on: {
    label: "On pace",
    tooltip: "On pace with the window",
    className: "border-sky-500/35 bg-sky-500/12 text-sky-700 dark:text-sky-300",
    icon: GaugeIcon,
  },
  ahead: {
    label: "Ahead of pace",
    tooltip: "Ahead of pace: spending faster than the window elapses",
    className: "border-amber-500/35 bg-amber-500/12 text-amber-700 dark:text-amber-300",
    icon: TrendingUpIcon,
  },
};

function PaceBadge({ pace }: { readonly pace: LimitPace }) {
  const meta = PACE_BADGE_META[pace];
  const Icon = meta.icon;
  return (
    <SharedTooltipTrigger
      label={meta.tooltip}
      render={
        <span
          className={cn(
            "inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium whitespace-nowrap",
            meta.className,
          )}
        />
      }
    >
      <Icon className="size-3 shrink-0" aria-hidden />
      <span>{meta.label}</span>
    </SharedTooltipTrigger>
  );
}

function accountInitials(email: string): string {
  const [local = "", domain = ""] = email.split("@");
  return `${local[0] ?? ""}${domain[0] ?? ""}`.toUpperCase() || "?";
}

function accountHue(email: string): number {
  let hash = 0;
  for (let index = 0; index < email.length; index += 1) {
    hash = (hash * 31 + email.charCodeAt(index)) | 0;
  }
  return Math.abs(hash) % 360;
}

function AccountChip({ email }: { readonly email: string }) {
  const hue = accountHue(email);
  const gt = useGT();
  return (
    <span
      role="img"
      aria-label={gt`Account ${{ initials: accountInitials(email) }}`}
      className="inline-flex size-4 shrink-0 items-center justify-center rounded-full text-3xs leading-none font-semibold"
      style={{ backgroundColor: `oklch(0.85 0.08 ${hue})`, color: `oklch(0.35 0.1 ${hue})` }}
    >
      {accountInitials(email)}
    </span>
  );
}

function AccountAvatar({
  account,
  className,
}: {
  readonly account: LimitAccount;
  readonly className?: string;
}) {
  if (account.redeem) {
    return (
      <ProviderInstanceIcon
        driverKind={account.driver}
        displayName={
          account.displayName ??
          providerClients.get(account.driver)?.label ??
          String(account.driver)
        }
        accentColor={account.accentColor}
        showBadge={Boolean(account.displayName)}
        indicatorBackground="var(--popover)"
        className={cn("size-5", className)}
        iconClassName="size-4 text-foreground/80"
      />
    );
  }
  return account.email ? <AccountChip email={account.email} /> : null;
}

function AccountName({
  account,
  className,
}: {
  readonly account: LimitAccount;
  readonly className?: string;
}) {
  if (account.displayName) return <span className={className}>{account.displayName}</span>;
  if (account.email) {
    return (
      <span className={cn("inline-flex min-w-0 items-center", className)}>
        <AccountChip email={account.email} />
      </span>
    );
  }
  return (
    <span className={className}>
      {providerClients.get(account.driver)?.label ?? String(account.driver)}
    </span>
  );
}

function Row({ label, children }: { readonly label: string; readonly children: ReactNode }) {
  return (
    <div className="grid grid-cols-[4.5rem_minmax(0,1fr)] gap-x-3">
      <span className="text-muted-foreground">{label}</span>
      <span className="min-w-0 text-foreground tabular-nums">{children}</span>
    </div>
  );
}

function SegmentPopover({
  account,
  window,
  reset,
  now,
  redeem,
  onRedeem,
}: {
  readonly account: LimitAccount;
  readonly window: LimitPoolMember["window"];
  readonly reset: LimitPoolWindow["resets"][number] | undefined;
  readonly now: number;
  readonly redeem: ReturnType<typeof useResetCredit> | null;
  readonly onRedeem: (choice: ResetCreditChoice) => void;
}) {
  const showUsed = useClientSettings((settings) => settings.usageLimitsShowUsed);
  const timestampFormat = usePrimarySettings((settings) => settings.timestampFormat);
  const gt = useGT();
  const m = useMessages();
  const remaining = remainingPercent(window);
  const displayed = usageLimitDisplayPercent(remaining, showUsed);
  const timeLeft = paceRemainingPercent(window, now);
  const resetsIn = formatResetsIn(window, now, m, "in");
  const where =
    account.environments.length > 0
      ? account.environments.map((environment) => environment.label).join(", ")
      : account.sourceLabel;
  const choices =
    redeem && account.redeem && account.limits.resetCredits?.availableCount
      ? resetCreditChoices(account.limits.resetCredits, account.redeem.input, now, true, m)
      : [];
  return (
    <div className="flex w-72 max-w-[calc(100vw-3rem)] flex-col gap-2.5 text-xs">
      <div className="flex min-w-0 flex-col gap-0.5">
        <span className="flex items-center gap-2 text-sm font-medium text-foreground">
          <AccountAvatar account={account} />
          <span className="truncate">
            {account.displayName ?? providerClients.get(account.driver)?.label ?? account.driver}
          </span>
        </span>
        {account.email ? (
          <RedactedSensitiveText
            value={account.email}
            ariaLabel={gt`Toggle account email visibility`}
            revealTooltip={gt`Click to reveal email`}
            hideTooltip={gt`Click to hide email`}
            className="w-fit"
          />
        ) : null}
      </div>
      <div className="flex flex-col gap-1 border-t border-border/60 pt-2.5">
        {account.plan ? (
          <Row label={gt({ context: "subscription plan" })`Plan`}>{account.plan}</Row>
        ) : null}
        {where ? (
          <Row
            label={
              account.environments.length > 0
                ? gt`Signed in`
                : gt({ context: "signed in through a source" })`Via`
            }
          >
            {where}
          </Row>
        ) : null}
      </div>
      <div className="flex flex-col gap-1 border-t border-border/60 pt-2.5">
        <Row
          label={
            showUsed
              ? gt({ context: "consumed usage" })`Used`
              : gt({ context: "remaining usage" })`Left`
          }
        >
          {displayed}%
        </Row>
        {window.resetsAt ? (
          <Row label={gt({ context: "when the usage window resets" })`Resets`}>
            {formatUpcomingTimestamp(window.resetsAt, timestampFormat, now, undefined, m)}
            {resetsIn ? ` · ${resetsIn}` : ""}
          </Row>
        ) : null}
        {timeLeft !== null ? (
          <Row label={gt`Even pace`}>
            {showUsed
              ? gt`${{ elapsed: usageLimitDisplayPercent(timeLeft, true) }}% used by now`
              : gt`${{ timeLeft }}% left by now`}
          </Row>
        ) : null}
        {reset && reset.restoresPercent > 0 ? (
          <Row label={gt({ context: "a reset credit restores part of the pool" })`Restores`}>
            {gt`+${{ percent: reset.restoresPercent }}% of pool`}
          </Row>
        ) : null}
      </div>
      {choices.length > 0 && redeem ? (
        <div className="flex flex-col gap-1.5 border-t border-border/60 pt-2.5 text-muted-foreground">
          {choices.map((choice) => (
            <span key={choice.key} className="flex items-center gap-3">
              <span className="tabular-nums">{choice.summary}</span>
              {choice.availableCount > 0 ? (
                <Button
                  size="xs"
                  variant="outline"
                  disabled={redeem.busy || !redeem.canManageProviders}
                  className="ms-auto"
                  onClick={() => onRedeem(choice)}
                >
                  {redeem.busy ? gt`Using…` : choice.actionLabel}
                </Button>
              ) : null}
            </span>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/**
 * Every segment on the page shares one popover, so hovering or clicking another
 * segment moves it instead of opening a second one. The payload is the segment
 * it currently describes.
 */
type SegmentPayload = Omit<Parameters<typeof SegmentPopover>[0], "now" | "onRedeem">;
const SegmentPopoverContext = createContext<ReturnType<
  typeof PopoverCreateHandle<SegmentPayload>
> | null>(null);

function ActiveSegmentPopover({
  handle,
  actions,
  payload,
  pools,
  now,
}: {
  readonly handle: ReturnType<typeof PopoverCreateHandle<SegmentPayload>>;
  readonly actions: RefObject<PopoverPrimitive.Root.Actions | null>;
  readonly payload: SegmentPayload;
  readonly pools: readonly LimitPool[];
  readonly now: number;
}) {
  const available = pools.some((pool) =>
    displayLimitWindows(pool).some((window) =>
      window.members.some(
        (member) =>
          member.account.key === payload.account.key &&
          member.window.id === payload.window.id &&
          member.window.kind === payload.window.kind &&
          Boolean(member.account.redeem) === Boolean(payload.redeem),
      ),
    ),
  );
  // The trigger is gone, so the popup has nothing to anchor to: an exit transition would
  // slide it to the viewport origin. Unmount it outright, which also clears Base UI's
  // active-trigger bookkeeping so the segment can open again when it comes back.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- closes the popover handle and unmounts the Base UI popup before paint when its trigger is gone
  useLayoutEffect(() => {
    if (available) return;
    handle.close();
    actions.current?.unmount();
  }, [available, handle, actions]);
  return (
    <PopoverPopup side="top" sideOffset={6}>
      <SegmentPopover
        {...payload}
        now={now}
        onRedeem={(choice) => {
          handle.close();
          payload.redeem?.confirm(choice);
        }}
      />
    </PopoverPopup>
  );
}

/**
 * The confirm is a sibling of the popover, not a child: dialogs stack under
 * popovers, and the popover closes as the confirm opens.
 */
function PoolSegment({
  account,
  ...props
}: {
  readonly account: LimitAccount;
  readonly window: LimitPoolMember["window"];
  readonly reset: LimitPoolWindow["resets"][number] | undefined;
  readonly refillPercent: number;
  readonly color: string;
  readonly now: number;
  readonly index: number;
  readonly showAccountName: boolean;
}) {
  return account.redeem ? (
    <RedeemableSegment account={account} redeemAt={account.redeem} {...props} />
  ) : (
    <SegmentTriggers account={account} redeem={null} {...props} />
  );
}

function RedeemableSegment({
  redeemAt,
  ...props
}: Omit<Parameters<typeof SegmentTriggers>[0], "redeem"> & {
  readonly redeemAt: NonNullable<LimitAccount["redeem"]>;
}) {
  const redeem = useResetCredit(redeemAt.environmentId);
  const gt = useGT();
  return (
    <>
      <SegmentTriggers redeem={redeem} {...props} />
      <ResetCreditDialog
        open={redeem.confirming}
        onOpenChange={redeem.setConfirming}
        choice={redeem.choice}
        onConfirm={() => void redeem.redeem()}
        disabled={!redeem.canManageProviders}
      />
      {/* The popover closed before the confirm, so progress and the outcome need a home outside it. */}
      {redeem.busy || redeem.status ? (
        <span role="status" className="col-span-full text-xs text-muted-foreground">
          <AccountName account={props.account} className="font-medium text-foreground" />{" "}
          {redeem.busy ? gt`Using reset credit…` : redeem.status}
        </span>
      ) : null}
    </>
  );
}

function SegmentTriggers({
  account,
  window,
  reset,
  redeem,
  refillPercent,
  color,
  now,
  index,
  showAccountName,
}: SegmentPayload & {
  readonly refillPercent: number;
  readonly color: string;
  readonly now: number;
  readonly index: number;
  readonly showAccountName: boolean;
}) {
  const showUsed = useClientSettings((settings) => settings.usageLimitsShowUsed);
  const popover = use(SegmentPopoverContext) ?? undefined;
  const payload: SegmentPayload = { account, window, reset, redeem };
  const remaining = remainingPercent(window);
  const displayed = usageLimitDisplayPercent(remaining, showUsed);
  const style = quotaStyle(remaining);
  const timeLeft = paceRemainingPercent(window, now);
  const [segmentRef, paceMark] = usePaceMark(
    timeLeft === null ? null : usageLimitDisplayPercent(timeLeft, showUsed),
  );
  const m = useMessages();
  const resetsIn = formatResetsIn(window, now, m);
  const refillIn = formatResetsIn(window, now, m, "refill");
  const credits = account.limits.resetCredits?.availableCount ?? 0;
  const gt = useGT();
  const name =
    account.displayName ?? (account.email ? accountInitials(account.email) : account.driver);
  const segmentLabel = [
    showUsed
      ? gt`${{ name }}: ${{ used: displayed }}% used`
      : gt`${{ name }}: ${{ remaining }}% left`,
    resetsIn,
    timeLeft === null ? null : gt`${{ timeLeft }}% of the window left`,
    credits
      ? gt`${plural(
          { count: credits },
          {
            one: part`${{ count: credits }} reset credit banked`,
            other: part`${{ count: credits }} reset credits banked`,
          },
        )}`
      : null,
  ]
    .filter(Boolean)
    .join(", ");
  const showRefillHatch = remaining < 100 && Boolean(reset) && refillPercent > 0;
  const hatchWidth = Math.min(100 - remaining, refillPercent);
  // A bare 45° gradient repeats every 5√2px, so some stripes rasterize thinner; a whole-pixel tile doesn't.
  const hatchPattern = {
    backgroundImage: `repeating-linear-gradient(135deg, transparent 0 1px, ${style.accent} 1px 2px, transparent 2px 50%)`,
    backgroundSize: "7px 7px",
  };
  const trackHeightClass = showAccountName ? "h-6 rounded-lg @2xl/pool:h-8" : "h-8 rounded-xl";
  const fillRadiusClass = showAccountName ? "rounded-lg" : "rounded-xl";
  return (
    <>
      <PopoverTrigger
        handle={popover}
        payload={payload}
        openOnHover
        render={
          <button
            ref={segmentRef}
            type="button"
            style={{ gridColumn: index, gridRow: 1, ...paceMark?.gappedTrack }}
            aria-label={segmentLabel}
            className={cn(
              "relative min-w-0 cursor-pointer bg-background/55 text-start ring-1 ring-inset ring-border/50 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background data-[popup-open]:ring-1 data-[popup-open]:ring-inset data-[popup-open]:ring-border",
              trackHeightClass,
            )}
          />
        }
      >
        <div aria-hidden className={cn("absolute inset-0 overflow-hidden", fillRadiusClass)}>
          {/* Clipped inside the rounded clip so the bar's own corners keep their antialiasing. */}
          <div className="absolute inset-0" style={paceMark?.gap}>
            <div
              aria-hidden
              className={cn(
                "absolute inset-y-0 left-0 overflow-hidden transition-[width] duration-300 ease-out",
                fillRadiusClass,
              )}
              style={{ width: `${displayed}%` }}
            >
              <div
                className={cn("absolute inset-0", showAccountName ? "opacity-75" : "opacity-95")}
                style={{ background: style.barGradient }}
              />
              <div
                className="absolute inset-0"
                style={{
                  background: "linear-gradient(180deg, rgba(255,255,255,0.22) 0%, transparent 55%)",
                }}
              />
              {showUsed && showRefillHatch && displayed > 0 ? (
                <div
                  aria-hidden
                  className="absolute inset-y-0 right-0 opacity-25"
                  style={{
                    width: `${(hatchWidth / displayed) * 100}%`,
                    ...hatchPattern,
                  }}
                />
              ) : null}
            </div>
            {!showUsed && showRefillHatch ? (
              <div
                aria-hidden
                className="absolute inset-y-0 right-0 opacity-25"
                style={{
                  width: `${hatchWidth}%`,
                  ...hatchPattern,
                }}
              />
            ) : null}
          </div>
        </div>
        {paceMark ? (
          <span
            aria-hidden
            className="absolute inset-y-0.5 w-[2.5px] -translate-x-1/2 rounded-full bg-foreground shadow-[0_0_6px_var(--background)]"
            style={paceMark.tick}
          />
        ) : null}
        {showAccountName ? (
          <span
            aria-hidden
            className="absolute inset-0 flex items-center justify-center overflow-hidden rounded-lg text-3xs leading-none font-semibold text-foreground/85 tabular-nums @2xl/pool:hidden"
          >
            {index}
          </span>
        ) : null}
        <div
          className={cn(
            "relative h-full min-w-0 items-center gap-1.5 overflow-hidden px-2.5 text-xs",
            fillRadiusClass,
            showAccountName ? "hidden @2xl/pool:flex" : "flex",
          )}
        >
          {showAccountName ? (
            <AccountName
              account={account}
              className="min-w-0 truncate font-medium text-foreground"
            />
          ) : null}
          {/* A single-account bar repeats the headline percentage. */}
          {showAccountName ? (
            <span className="shrink-0 font-semibold text-foreground tabular-nums">
              {usageLimitDisplayPercent(remaining, showUsed)}%
            </span>
          ) : null}
          {(showAccountName && resetsIn) || credits ? (
            <span className="ms-auto flex min-w-0 items-center gap-1.5 overflow-hidden rounded-sm bg-background/85 px-1.5 py-0.5 text-2xs whitespace-nowrap text-foreground tabular-nums">
              {showAccountName ? (refillIn ?? "") : null}
              {credits ? (
                <>
                  {showAccountName && resetsIn ? (
                    <span aria-hidden className="text-muted-foreground">
                      ·
                    </span>
                  ) : null}
                  <span aria-hidden className="inline-flex items-center gap-0.5 font-semibold">
                    <TicketIcon className="size-3" aria-hidden />
                    {credits}
                  </span>
                </>
              ) : null}
            </span>
          ) : null}
        </div>
      </PopoverTrigger>
      {showAccountName ? <LegendRow payload={payload} color={color} now={now} index={index} /> : null}
    </>
  );
}

function LegendRow({
  payload,
  color,
  now,
  index,
}: {
  readonly payload: SegmentPayload;
  readonly color: string;
  readonly now: number;
  readonly index: number;
}) {
  const showUsed = useClientSettings((settings) => settings.usageLimitsShowUsed);
  const popover = use(SegmentPopoverContext) ?? undefined;
  const { account, window } = payload;
  const remaining = remainingPercent(window);
  const m = useMessages();
  const resetsIn = formatResetsIn(window, now, m, "refill");
  const credits = account.limits.resetCredits?.availableCount ?? 0;
  const gt = useGT();
  return (
    <PopoverTrigger
      handle={popover}
      payload={payload}
      style={{ gridColumn: "1 / -1", gridRow: index + 1 }}
      render={<Button variant="ghost" size="compact" />}
      className="min-w-0 @2xl/pool:hidden"
    >
      <span className="relative inline-flex size-4 shrink-0 items-center justify-center rounded-sm text-3xs leading-none font-semibold text-foreground/80 tabular-nums">
        <span
          aria-hidden
          className="absolute inset-0 rounded-sm opacity-35"
          style={{ backgroundColor: color }}
        />
        <span className="sr-only">{`${gt`Segment`} `}</span>
        <span className="relative">{index}</span>
      </span>
      <AccountName account={account} className="min-w-0 truncate font-medium text-foreground" />
      <span className="shrink-0 font-semibold text-foreground tabular-nums">
        {usageLimitDisplayPercent(remaining, showUsed)}%
      </span>
      <span className="ms-auto flex shrink-0 items-center gap-1.5 text-2xs text-muted-foreground tabular-nums">
        {resetsIn ?? ""}
        {credits ? (
          <>
            {resetsIn ? <span aria-hidden>·</span> : null}
            <span
              aria-hidden
              className="inline-flex items-center gap-0.5 font-semibold text-foreground"
            >
              <TicketIcon className="size-3" aria-hidden />
              {credits}
            </span>
            <span className="sr-only">
              {gt`${plural(
                { count: credits },
                {
                  one: part`${{ count: credits }} reset credit banked`,
                  other: part`${{ count: credits }} reset credits banked`,
                },
              )}`}
            </span>
          </>
        ) : null}
      </span>
    </PopoverTrigger>
  );
}

function PoolBar({
  pool,
  color,
  now,
}: {
  readonly pool: LimitPoolWindow;
  readonly color: string;
  readonly now: number;
}) {
  const restores = new Map(pool.resets.map((reset) => [reset.member.account.key, reset]));
  const gt = useGT();
  return (
    <div className="@container/pool min-w-0">
      <div
        className="grid gap-x-1 gap-y-1"
        style={{ gridTemplateColumns: `repeat(${pool.columns.length}, minmax(0, 1fr))` }}
      >
        {pool.columns.map((member, position) =>
          member.window ? (
            <PoolSegment
              key={member.account.key}
              account={member.account}
              window={member.window}
              reset={restores.get(member.account.key)}
              refillPercent={member.refillPercent}
              color={normalizeProviderAccentColor(member.account.accentColor) ?? color}
              now={now}
              index={position + 1}
              showAccountName={pool.columns.length > 1}
            />
          ) : pool.kind === "monthly" && member.account.limits.zeroSpendCap ? (
            <div
              key={member.account.key}
              style={{ gridColumn: position + 1, gridRow: 1 }}
              className="flex h-5 min-w-0 items-center justify-center gap-1.5 overflow-hidden rounded-md border border-dashed border-border text-3xs whitespace-nowrap text-muted-foreground @2xl/pool:h-8 @2xl/pool:justify-start @2xl/pool:px-2 @2xl/pool:text-xs"
            >
              <AccountName
                account={member.account}
                className="hidden min-w-0 truncate @2xl/pool:inline-flex"
              />
              {gt`$0 cap`}
            </div>
          ) : null,
        )}
      </div>
    </div>
  );
}

function PoolWindowCard({
  pool,
  color,
  now,
  label,
  description,
}: {
  readonly pool: LimitPoolWindow;
  readonly color: string;
  readonly now: number;
  readonly label?: string | null | undefined;
  readonly description?: string | undefined;
}) {
  const showUsed = useClientSettings((settings) => settings.usageLimitsShowUsed);
  const timestampFormat = usePrimarySettings((settings) => settings.timestampFormat);
  const m = useMessages();
  const nextRefill = pool.resets.find((reset) => reset.at > now && reset.restoresPercent > 0);
  const displayed = usageLimitDisplayPercent(pool.remainingPercent, showUsed);
  const style = quotaStyle(pool.remainingPercent);
  const isMultiAccount = pool.columns.length > 1;
  const singleWindow = !isMultiAccount ? (pool.columns[0]?.window ?? null) : null;
  const resetsIn = singleWindow ? formatResetsIn(singleWindow, now, m) : null;
  const resetsAt =
    singleWindow && singleWindow.resetsAt
      ? formatUpcomingTimestamp(singleWindow.resetsAt, timestampFormat, now, undefined, m)
      : null;
  const rawTitle = label === null ? null : (label ?? pool.label);
  const split = rawTitle !== null ? splitWindowLabel(rawTitle) : null;
  const short = isShortWindow({ kind: pool.kind, label: rawTitle ?? pool.label });
  const delta =
    pool.paceRemainingPercent !== null
      ? Math.round(pool.remainingPercent - pool.paceRemainingPercent)
      : null;
  const paceTargetDisplayed =
    pool.paceRemainingPercent !== null
      ? usageLimitDisplayPercent(pool.paceRemainingPercent, showUsed)
      : null;

  return (
    <div
      className={cn(
        "group relative flex flex-col gap-3.5 overflow-hidden rounded-2xl border border-border/70 bg-card/70 p-5 shadow-sm transition-colors hover:border-border",
        isMultiAccount && "md:col-span-2",
      )}
    >
      <div
        aria-hidden
        className="absolute inset-x-0 top-0 h-[2px]"
        style={{ background: style.topHairline }}
      />

      {/* Header row */}
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-wrap items-center gap-2 pt-0.5">
          {split ? (
            <span className="truncate text-sm font-semibold tracking-tight text-foreground">
              {split.title}
            </span>
          ) : null}
          {split?.badge ? (
            <span className="shrink-0 rounded-full border border-border/60 bg-background/55 px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
              {split.badge}
            </span>
          ) : null}
        </div>
        <QuotaDonut
          pct={displayed}
          accent={style.accent}
          size={44}
          strokeWidth={4}
          center={
            short ? (
              <ZapIcon className="size-3.5" style={{ color: style.accent }} />
            ) : (
              <CalendarRangeIcon className="size-3.5" style={{ color: style.accent }} />
            )
          }
        />
      </div>

      {/* Metric row */}
      <div className="flex flex-wrap items-center gap-2.5">
        <span className="flex items-baseline gap-1.5">
          <span className={cn("text-3xl font-bold tracking-tight tabular-nums", style.textClass)}>
            {displayed}%
          </span>
          <span className="text-sm font-medium text-muted-foreground">
            {showUsed ? (
              <T context="consumed usage percentage">used</T>
            ) : (
              <T context="remaining usage percentage">left</T>
            )}
          </span>
        </span>
        {pool.pace ? <PaceBadge pace={pool.pace} /> : null}
      </div>

      {/* Progress bar */}
      <PoolBar pool={pool} color={color} now={now} />

      {/* Footer telemetry row */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 text-xs text-muted-foreground">
        <div className="min-w-0 tabular-nums">
          {delta !== null && paceTargetDisplayed !== null ? (
            <span>
              {`Even pace ${paceTargetDisplayed}% · `}
              <span
                className={
                  delta >= 0
                    ? "font-medium text-emerald-600 dark:text-emerald-300"
                    : "font-medium text-amber-600 dark:text-amber-300"
                }
              >
                {showUsed
                  ? `${delta >= 0 ? "-" : "+"}${Math.abs(delta)}% ${delta >= 0 ? "below" : "above"}`
                  : `${delta >= 0 ? "+" : "-"}${Math.abs(delta)}% buffer`}
              </span>
            </span>
          ) : pool.remainingPercent >= 100 ? (
            <span>Full quota available</span>
          ) : null}
        </div>
        {isMultiAccount && nextRefill ? (
          <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-border/60 bg-background/55 px-2.5 py-0.5 text-[11px] font-medium text-foreground/90 tabular-nums">
            <T context="usage limit refill">
              <span className="font-medium text-foreground">
                ↻ +<Var>{nextRefill.restoresPercent}</Var>%
              </span>{" "}
              in <Var>{formatDuration(nextRefill.at - now, m)}</Var>
            </T>
          </span>
        ) : !isMultiAccount && resetsIn ? (
          <span
            title={resetsAt ? `Resets ${resetsAt}` : undefined}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-border/60 bg-background/55 px-2.5 py-0.5 text-[11px] font-medium text-foreground/90 tabular-nums"
          >
            <RotateCcwIcon className="size-3 text-muted-foreground" aria-hidden />
            <span>{resetsIn}</span>
          </span>
        ) : null}
      </div>

      {description ? <p className="text-xs text-muted-foreground">{description}</p> : null}
    </div>
  );
}

type ExternalUsageLink = ReturnType<typeof collectExternalUsageLinks>[number];

function ExternalUsageMessage({ link }: { readonly link: ExternalUsageLink }) {
  return link.url === CHATGPT_USAGE_URL ? (
    <T>
      T3 Code cannot show limits for ChatGPT connections. View your usage in ChatGPT, or use a Codex
      CLI subscription login to see limits here.
    </T>
  ) : (
    (link.message ?? null)
  );
}

function ManageUsageButton({ link }: { readonly link: ExternalUsageLink }) {
  const gt = useGT();
  return (
    <Button
      variant="ghost-muted"
      size="xs"
      onClick={() => void ensureLocalApi().shell.openExternal(link.url)}
    >
      {gt`Manage usage`}
      <ExternalLinkIcon className="size-3.5" aria-hidden="true" />
    </Button>
  );
}

/** A provider that already has limit bars keeps its external usage note behind an info button. */
function ExternalUsageInfo({ link }: { readonly link: ExternalUsageLink }) {
  return (
    <Popover>
      <PopoverTrigger
        openOnHover
        render={<Button size="icon-micro" variant="ghost-muted" aria-label={link.label} />}
      >
        <InfoIcon className="size-3.5" />
      </PopoverTrigger>
      <PopoverPopup
        side="bottom"
        align="start"
        width="md"
        padding="compact"
        aria-label={link.label}
      >
        <div className="flex flex-col items-start gap-1.5 text-xs">
          <p className="text-foreground">
            <ExternalUsageMessage link={link} />
          </p>
          <p className="break-words text-muted-foreground">{link.accounts.join(", ")}</p>
          <span className="-ms-2">
            <ManageUsageButton link={link} />
          </span>
        </div>
      </PopoverPopup>
    </Popover>
  );
}

function PoolSection({
  pool,
  now,
  links,
}: {
  readonly pool: LimitPool;
  readonly now: number;
  readonly links: readonly ExternalUsageLink[];
}) {
  const color = barColor(pool.driver);
  const label = providerClients.get(pool.driver)?.label ?? String(pool.driver);
  const windows = displayLimitWindows(pool);
  const m = useMessages();
  const plans = [
    ...new Set(pool.accounts.map((account) => account.plan?.trim()).filter(Boolean) as string[]),
  ];
  const providerAvg =
    windows.length > 0
      ? Math.round(
          windows.reduce((sum, window) => sum + window.remainingPercent, 0) / windows.length,
        )
      : null;
  const providerStyle = providerAvg !== null ? quotaStyle(providerAvg) : null;

  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 flex-wrap items-center gap-2.5">
          <div className="flex size-9 shrink-0 items-center justify-center rounded-xl border border-border/70 bg-card/80 shadow-xs">
            <ProviderInstanceIcon
              driverKind={pool.driver}
              displayName={label}
              indicatorBackground="var(--card)"
              className="size-5"
              iconClassName="size-4 text-foreground/90"
            />
          </div>
          <h2 className="text-base font-semibold tracking-tight text-foreground">{label}</h2>
          {plans.map((plan) => (
            <span
              key={plan}
              className="rounded-full border border-border/60 bg-background/55 px-2 py-0.5 text-[11px] font-medium text-muted-foreground"
            >
              {plan}
            </span>
          ))}
          {pool.accounts.length > 1 ? (
            <span className="rounded-full border border-border/60 bg-background/55 px-2 py-0.5 text-[11px] font-medium text-muted-foreground tabular-nums">
              {`${pool.accounts.length} accounts`}
            </span>
          ) : null}
          {links.map((link) => (
            <ExternalUsageInfo key={`${link.driver}:${link.url}`} link={link} />
          ))}
        </div>
        {providerAvg !== null && providerStyle ? (
          <span
            className={cn(
              "inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium tabular-nums",
              providerStyle.badgeClass,
            )}
          >
            <span
              aria-hidden
              className="size-1.5 rounded-full"
              style={{ backgroundColor: providerStyle.accent }}
            />
            {`${providerAvg}% avg · ${windows.length} ${windows.length === 1 ? "window" : "windows"}`}
          </span>
        ) : null}
      </div>
      <div className={windows.length > 1 ? "grid gap-4 md:grid-cols-2" : "grid gap-4"}>
        {windows.map((window) => {
          const details =
            pool.driver === "cursor" ? cursorUsageWindowDetails(window.id, pool, m) : undefined;
          return (
            <PoolWindowCard
              key={`${window.kind}:${window.id}`}
              pool={window}
              color={color}
              now={now}
              label={details?.label}
              description={details?.description}
            />
          );
        })}
      </div>
    </section>
  );
}

function LimitsOverviewStrip({
  pools,
  quotaSources,
  now,
}: {
  readonly pools: readonly LimitPool[];
  readonly quotaSources: ReturnType<typeof collectHttpQuotaSources>;
  readonly now: number;
}) {
  const showUsed = useClientSettings((settings) => settings.usageLimitsShowUsed);
  const timestampFormat = usePrimarySettings((settings) => settings.timestampFormat);
  const m = useMessages();

  const items: Array<{
    readonly label: string;
    readonly remaining: number;
    readonly resetsAtMs: number | null;
    readonly resetsAtRaw: string | null;
    readonly resetsIn: string | null;
  }> = [];

  for (const pool of pools) {
    const providerLabel = providerClients.get(pool.driver)?.label ?? String(pool.driver);
    for (const window of displayLimitWindows(pool)) {
      const firstWindow = window.columns.find((col) => col.window !== null)?.window ?? null;
      const resetsAtRaw = firstWindow?.resetsAt ?? null;
      const parsed = resetsAtRaw ? Date.parse(resetsAtRaw) : Number.NaN;
      const resetsAtMs = Number.isFinite(parsed) && parsed > now ? parsed : null;
      const resetsIn = firstWindow ? formatResetsIn(firstWindow, now, m) : null;
      items.push({
        label: window.label || providerLabel,
        remaining: window.remainingPercent,
        resetsAtMs,
        resetsAtRaw,
        resetsIn,
      });
    }
  }

  for (const source of quotaSources) {
    for (const account of source.quotaAccounts ?? []) {
      for (const window of account.windows) {
        const resetsAtRaw = window.resetsAt ?? null;
        const parsed = resetsAtRaw ? Date.parse(resetsAtRaw) : Number.NaN;
        const resetsAtMs = Number.isFinite(parsed) && parsed > now ? parsed : null;
        const resetsIn = formatResetsIn(window, now, m);
        items.push({
          label: `${account.label} · ${window.label}`,
          remaining: remainingPercent(window),
          resetsAtMs,
          resetsAtRaw,
          resetsIn,
        });
      }
    }
  }

  if (items.length === 0) return null;

  const providerCount = pools.length + quotaSources.length;
  const windowCount = items.length;
  const avgRemaining = Math.round(
    items.reduce((sum, item) => sum + item.remaining, 0) / windowCount,
  );
  const avgStyle = quotaStyle(avgRemaining);

  const lowest = items.reduce((min, cur) => (cur.remaining < min.remaining ? cur : min));
  const lowestStyle = quotaStyle(lowest.remaining);
  const lowestDisplayed = usageLimitDisplayPercent(lowest.remaining, showUsed);

  const futureResets = items.filter(
    (item): item is typeof item & { readonly resetsAtMs: number; readonly resetsIn: string } =>
      item.resetsAtMs !== null && Boolean(item.resetsIn),
  );
  const soonest =
    futureResets.length > 0
      ? futureResets.reduce((min, cur) => (cur.resetsAtMs < min.resetsAtMs ? cur : min))
      : null;
  const soonestFormatted =
    soonest && soonest.resetsAtRaw
      ? formatUpcomingTimestamp(soonest.resetsAtRaw, timestampFormat, now, undefined, m)
      : null;

  return (
    <div className="flex flex-col gap-3">
      <div className="grid gap-3 sm:grid-cols-3">
        {/* Card 1: Pool Health */}
        <div className="relative flex items-center gap-3.5 overflow-hidden rounded-2xl border border-border/70 bg-card/70 p-4 shadow-sm">
          <div
            aria-hidden
            className="absolute inset-x-0 top-0 h-[2px]"
            style={{ background: avgStyle.topHairline }}
          />
          <QuotaDonut pct={avgRemaining} accent={avgStyle.accent} size={46} strokeWidth={4.5} />
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
              Pool Health
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-2xl font-bold tracking-tight text-foreground tabular-nums">
                {avgRemaining}%
              </span>
              <span
                className={cn(
                  "rounded-full border px-2 py-0.5 text-[10px] font-semibold",
                  avgStyle.badgeClass,
                )}
              >
                {avgStyle.statusLabel}
              </span>
            </div>
            <span className="truncate text-[11px] text-muted-foreground tabular-nums">
              {`${windowCount} ${windowCount === 1 ? "window" : "windows"} · ${providerCount} ${providerCount === 1 ? "provider" : "providers"}`}
            </span>
          </div>
        </div>

        {/* Card 2: Lowest Quota */}
        <div className="relative flex flex-col justify-between gap-2 overflow-hidden rounded-2xl border border-border/70 bg-card/70 p-4 shadow-sm">
          <div
            aria-hidden
            className="absolute inset-x-0 top-0 h-[2px]"
            style={{ background: lowestStyle.topHairline }}
          />
          <div className="flex flex-col gap-0.5">
            <span className="text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
              Lowest Quota
            </span>
            <div className="flex items-baseline gap-1.5">
              <span
                className={cn(
                  "text-2xl font-bold tracking-tight tabular-nums",
                  lowestStyle.textClass,
                )}
              >
                {lowestDisplayed}%
              </span>
              <span className="text-xs font-medium text-muted-foreground">
                {showUsed ? "used" : "left"}
              </span>
            </div>
          </div>
          <div className="flex flex-col gap-1.5">
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-background/60 ring-1 ring-inset ring-border/40">
              <div
                className="h-full rounded-full transition-[width] duration-300 ease-out"
                style={{ width: `${lowestDisplayed}%`, background: lowestStyle.barGradient }}
              />
            </div>
            <span className="truncate text-[11px] text-muted-foreground">{lowest.label}</span>
          </div>
        </div>

        {/* Card 3: Next Reset */}
        <div className="relative flex flex-col justify-between gap-2 overflow-hidden rounded-2xl border border-border/70 bg-card/70 p-4 shadow-sm">
          <div
            aria-hidden
            className="absolute inset-x-0 top-0 h-[2px]"
            style={{
              background: "linear-gradient(90deg, rgba(148,163,184,0.55), transparent)",
            }}
          />
          <div className="flex items-start justify-between gap-2">
            <div className="flex min-w-0 flex-col gap-0.5">
              <span className="text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
                Next Reset
              </span>
              <span className="truncate text-2xl font-bold tracking-tight text-foreground tabular-nums">
                {soonest ? soonest.resetsIn : "All full"}
              </span>
            </div>
            <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-xl border border-border/60 bg-background/55 text-muted-foreground">
              <ClockIcon className="size-4" aria-hidden />
            </span>
          </div>
          <span className="truncate text-[11px] text-muted-foreground">
            {soonest
              ? `${soonest.label}${soonestFormatted ? ` · ${soonestFormatted}` : ""}`
              : "No active cooldown"}
          </span>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-1 text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-2">
          <span
            aria-hidden
            className="inline-block h-3 w-[2.5px] rounded-full bg-foreground shadow-[0_0_5px_var(--background)]"
          />
          <span>
            Vertical tick = even-pace target across the window · Hover or click any bar for account
            details
          </span>
        </span>
      </div>
    </div>
  );
}

export function UsageLimitsPooled({
  presentations,
  now,
}: {
  readonly presentations: Parameters<typeof collectLimitAccounts>[0];
  readonly now: number;
}) {
  const showUsed = useClientSettings((settings) => settings.usageLimitsShowUsed);
  const gt = useGT();
  const m = useMessages();
  const [segmentPopover] = useState(() => PopoverCreateHandle<SegmentPayload>());
  const segmentPopoverActions = useRef<PopoverPrimitive.Root.Actions | null>(null);
  const pools = collectLimitPools(collectLimitAccounts(presentations), now);
  const quotaSources = collectHttpQuotaSources(presentations);
  const notices = collectLimitNotices(presentations, m);
  const externalLinks = collectExternalUsageLinks(presentations, m);
  const unplacedLinks = externalLinks.filter(
    (link) => !pools.some((pool) => pool.driver === link.driver),
  );
  return (
    <div className="flex flex-col gap-8">
      {pools.length === 0 &&
      notices.length === 0 &&
      externalLinks.length === 0 &&
      quotaSources.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          <T>No provider on the selected environments reports subscription limits.</T>
        </p>
      ) : null}
      <LimitsOverviewStrip pools={pools} quotaSources={quotaSources} now={now} />
      <SegmentPopoverContext value={segmentPopover}>
        {pools.map((pool) => (
          <Fragment key={pool.driver}>
            <PoolSection
              pool={pool}
              now={now}
              links={externalLinks.filter((link) => link.driver === pool.driver)}
            />
          </Fragment>
        ))}
      </SegmentPopoverContext>
      <Popover handle={segmentPopover} actionsRef={segmentPopoverActions}>
        {({ payload }) =>
          payload ? (
            <ActiveSegmentPopover
              handle={segmentPopover}
              actions={segmentPopoverActions}
              payload={payload}
              pools={pools}
              now={now}
            />
          ) : null
        }
      </Popover>
      {quotaSources.map((source) => (
        <section key={source.key} className="flex flex-col gap-4">
          <h2 className="text-base font-semibold tracking-tight text-foreground">{source.label}</h2>
          <div className="grid gap-4 md:grid-cols-2">
            {source.quotaAccounts?.flatMap((account) =>
              account.windows.map((window) => {
                const remaining = remainingPercent(window);
                const displayed = usageLimitDisplayPercent(remaining, showUsed);
                const style = quotaStyle(remaining);
                const reset = formatResetsIn(window, now, m);
                const short = isShortWindow({ kind: window.kind, label: window.label });
                return (
                  <div
                    key={`${account.id}:${window.id}`}
                    className="relative flex flex-col gap-3.5 overflow-hidden rounded-2xl border border-border/70 bg-card/70 p-5 shadow-sm"
                  >
                    <div
                      aria-hidden
                      className="absolute inset-x-0 top-0 h-[2px]"
                      style={{ background: style.topHairline }}
                    />
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex min-w-0 flex-wrap items-center gap-2 pt-0.5">
                        <span className="truncate text-sm font-semibold tracking-tight text-foreground">
                          {account.label}
                        </span>
                        <span className="shrink-0 rounded-full border border-border/60 bg-background/55 px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                          {window.label}
                        </span>
                      </div>
                      <QuotaDonut
                        pct={displayed}
                        accent={style.accent}
                        size={42}
                        strokeWidth={4}
                        center={
                          short ? (
                            <ZapIcon className="size-3.5" style={{ color: style.accent }} />
                          ) : (
                            <CalendarRangeIcon
                              className="size-3.5"
                              style={{ color: style.accent }}
                            />
                          )
                        }
                      />
                    </div>
                    <div className="flex items-baseline gap-1.5">
                      <span
                        className={cn(
                          "text-3xl font-bold tracking-tight tabular-nums",
                          style.textClass,
                        )}
                      >
                        {displayed}%
                      </span>
                      <span className="text-sm font-medium text-muted-foreground">
                        {showUsed ? "used" : "left"}
                      </span>
                    </div>
                    <div className="h-2.5 w-full overflow-hidden rounded-full bg-background/55 ring-1 ring-inset ring-border/50">
                      <div
                        className="h-full rounded-full transition-[width] duration-300 ease-out"
                        style={{ width: `${displayed}%`, background: style.barGradient }}
                      />
                    </div>
                    {reset ? (
                      <div className="flex justify-end">
                        <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-border/60 bg-background/55 px-2.5 py-0.5 text-[11px] font-medium text-foreground/90 tabular-nums">
                          <RotateCcwIcon className="size-3 text-muted-foreground" aria-hidden />
                          <span>{reset}</span>
                        </span>
                      </div>
                    ) : null}
                  </div>
                );
              }),
            )}
          </div>
        </section>
      ))}
      {unplacedLinks.map((link) => (
        <section
          key={`${link.driver}:${link.url}`}
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4"
        >
          <div className="flex min-w-0 flex-1 items-center gap-3">
            {link.url === CHATGPT_USAGE_URL ? (
              <OpenAI className="size-5 shrink-0" aria-hidden="true" />
            ) : null}
            <div className="min-w-0 space-y-1">
              <h2 className="text-sm font-medium">{link.label}</h2>
              <p className="text-xs break-words text-muted-foreground">
                {link.accounts.join(", ")}
              </p>
              <p className="max-w-xl text-xs text-muted-foreground empty:hidden">
                <ExternalUsageMessage link={link} />
              </p>
            </div>
          </div>
          <ManageUsageButton link={link} />
        </section>
      ))}
      <LimitNotices notices={notices} />
    </div>
  );
}

function LimitNotices({ notices }: { readonly notices: readonly string[] }) {
  if (notices.length === 0) return null;
  return (
    <Alert variant="warning" controlAlignment="first-line">
      <AlertTriangleIcon />
      {notices.map((notice) => (
        <AlertTitle key={notice} className="break-words">
          {notice}
        </AlertTitle>
      ))}
    </Alert>
  );
}
