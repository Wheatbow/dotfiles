/**
 * Provider usage
 *
 * `/usage [provider]` queries usage limits for the active provider (or an
 * explicit `opencode-go` / `mistral`) and writes the windows into the
 * transcript.
 *
 * OpenCode uses the OpenCode Zen usage endpoint for the OpenCode Go provider.
 * Mistral uses the public monthly billing budget endpoint, which reports the
 * API and Vibe allowances.
 *
 * It never calls ctx.ui.setStatus(), so nothing is added to the footer.
 * Press Ctrl+O on the card to expand bars and the raw response data.
 */

import type { EntryRenderer, ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { Box, Text } from "@earendil-works/pi-tui";

const OPENCODE_PROVIDER_ID = "opencode-go";
const OPENCODE_USAGE_URL = "https://opencode.ai/zen/go/v1/usage";
const OPENCODE_OFFICIAL_HOST = "opencode.ai";

const MISTRAL_PROVIDER_ID = "mistral";
const MISTRAL_OFFICIAL_HOST = "api.mistral.ai";
const MISTRAL_BUDGET_URL = "https://api.mistral.ai/v1/billing/budget";
const MISTRAL_SUBSCRIPTION_URL = "https://api.mistral.ai/v1/billing/subscription";

const FETCH_TIMEOUT_MS = 15_000;
const MAX_BODY_BYTES = 64 * 1024;
const ENTRY_TYPE = "usage";
const LEGACY_ENTRY_TYPE = "opencode-usage";

const WINDOW_DEFS = [
	{ key: "rolling", label: "Rolling" },
	{ key: "weekly", label: "Weekly" },
	{ key: "monthly", label: "Monthly" },
] as const;

type WindowKey = (typeof WINDOW_DEFS)[number]["key"];
type ProviderId = "opencode-go" | "mistral";

const PROVIDER_DEFS: Record<ProviderId, { label: string }> = {
	"opencode-go": { label: "OpenCode Go" },
	mistral: { label: "Mistral" },
};

const MISTRAL_PLAN_NAMES: Record<string, string> = {
	FREE: "Free",
	INDIVIDUAL: "Pro",
	PRO: "Pro",
	EDU: "Student",
	EDUCATION: "Education",
	TEAM: "Team",
	MAX: "Max",
	ENTERPRISE: "Enterprise",
};

interface UsageWindow {
	key: string;
	label: string;
	status: string;
	usedPercent: number;
	/** Epoch milliseconds. */
	resetsAt?: number;
	/** Optional amount detail, such as "$3.92 / $25.50". */
	detail?: string;
}

interface UsageData {
	provider?: ProviderId;
	plan?: string;
	checkedAt: number;
	source?: string;
	windows: UsageWindow[];
	notes: string[];
}

export default function usageExtension(pi: ExtensionAPI) {
	const renderUsage: EntryRenderer<UsageData> = (entry, { expanded }, theme) => {
		const box = new Box(1, 1, (text) => theme.bg("customMessageBg", text));
		const data = entry.data;
		if (!data || !Array.isArray(data.windows)) {
			box.addChild(new Text(theme.fg("dim", "Provider usage unavailable."), 0, 0));
			return box;
		}

		const label = providerLabel(data.provider);
		const source = data.source ? ` ${theme.fg("dim", `via ${data.source}`)}` : "";
		const plan = data.plan ? ` ${theme.fg("muted", `· ${data.plan}`)}` : "";
		box.addChild(
			new Text(
				`${theme.fg("accent", `${label} usage`)}${plan} ${theme.fg("dim", `checked ${clock(data.checkedAt)}`)}${source}`,
				0,
				0,
			),
		);

		const labelWidth = data.windows.length > 0 ? Math.max(...data.windows.map((window) => window.label.length)) : 0;
		for (const window of data.windows) {
			const parts = [
				theme.fg("muted", window.label.padEnd(labelWidth)),
				"  ",
				theme.bold(`${window.usedPercent.toFixed(0)}% used`),
			];
			if (window.detail) parts.push("  ", theme.fg("dim", window.detail));
			const reset = countdown(window.resetsAt, data.checkedAt);
			if (reset) parts.push("  ", theme.fg("dim", reset));
			if (expanded) parts.push("  ", theme.fg("dim", bar(window.usedPercent)));
			if (window.status !== "ok") parts.push("  ", theme.fg("warning", window.status));
			box.addChild(new Text(parts.join(""), 0, 0));
		}

		for (const note of data.notes) box.addChild(new Text(theme.fg("warning", note), 0, 0));
		if (expanded) box.addChild(new Text(theme.fg("dim", JSON.stringify(data, null, 2)), 0, 0));

		return box;
	};
	pi.registerEntryRenderer<UsageData>(ENTRY_TYPE, renderUsage);
	pi.registerEntryRenderer<UsageData>(LEGACY_ENTRY_TYPE, renderUsage);

	pi.registerCommand("usage", {
		description: "Show usage limits (opencode-go or mistral; defaults to the active provider)",
		handler: async (args, ctx) => {
			const provider = selectProvider(args, ctx);
			if (!provider) {
				ctx.ui.notify(
					`Unknown provider "${args.trim()}". Use /usage, /usage opencode-go, or /usage mistral.`,
					"warning",
				);
				return;
			}
			try {
				pi.appendEntry<UsageData>(ENTRY_TYPE, await fetchUsage(provider, ctx));
			} catch (error) {
				ctx.ui.notify(`${PROVIDER_DEFS[provider].label} usage failed: ${errorMessage(error)}`, "error");
			}
		},
	});
}

function selectProvider(args: string, ctx: ExtensionContext): ProviderId | undefined {
	const requested = args.trim().toLowerCase();
	if (!requested) {
		const active = ctx.model?.provider;
		return active && isProviderId(active) ? active : OPENCODE_PROVIDER_ID;
	}
	if (requested === "opencode" || requested === "opencode-go" || requested === "go") return "opencode-go";
	if (requested === "mistral" || requested === "mistral.ai" || requested === "mistral-ai") return "mistral";
	return undefined;
}

function isProviderId(value: string): value is ProviderId {
	return value === OPENCODE_PROVIDER_ID || value === MISTRAL_PROVIDER_ID;
}

function providerLabel(provider: ProviderId | undefined): string {
	return PROVIDER_DEFS[provider ?? OPENCODE_PROVIDER_ID]?.label ?? PROVIDER_DEFS[OPENCODE_PROVIDER_ID].label;
}

async function fetchUsage(provider: ProviderId, ctx: ExtensionContext): Promise<UsageData> {
	return provider === "mistral" ? fetchMistralUsage(ctx) : fetchOpenCodeUsage(ctx);
}

async function fetchOpenCodeUsage(ctx: ExtensionContext): Promise<UsageData> {
	const { resolved, headers } = await resolveAuth(ctx, OPENCODE_PROVIDER_ID, OPENCODE_OFFICIAL_HOST);

	const response = await fetch(OPENCODE_USAGE_URL, {
		headers,
		signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
	});
	const text = (await response.text()).slice(0, MAX_BODY_BYTES);
	if (!response.ok) {
		throw new Error(`usage endpoint returned ${response.status} ${response.statusText}: ${firstLine(text)}`);
	}

	let body: unknown;
	try {
		body = JSON.parse(text);
	} catch {
		throw new Error("usage endpoint returned invalid JSON");
	}

	const usage = asRecord(asRecord(body)?.usage);
	if (!usage) throw new Error("usage endpoint response has no usage object");

	const windows: UsageWindow[] = [];
	const notes: string[] = [];
	for (const def of WINDOW_DEFS) {
		const raw = asRecord(usage[def.key]);
		if (!raw) continue;
		const status = typeof raw.status === "string" && raw.status.trim() ? raw.status.trim() : "unknown";
		if (status !== "ok" && status !== "rate-limited") {
			notes.push(`${def.label} window unavailable (${status} status).`);
			continue;
		}
		const percent = asPercent(raw.percent);
		if (percent === undefined) {
			notes.push(`${def.label} window returned no usable percentage.`);
			continue;
		}
		const resetsAt = asTimestamp(raw.resetsAt);
		windows.push({
			key: def.key,
			label: def.label,
			status,
			usedPercent: percent,
			...(resetsAt !== undefined ? { resetsAt } : {}),
		});
	}
	if (windows.length === 0) {
		throw new Error(`no displayable usage windows. ${notes.join(" ") || "Retry later."}`);
	}

	return {
		provider: OPENCODE_PROVIDER_ID,
		checkedAt: Date.now(),
		...(resolved.source ? { source: resolved.source } : {}),
		windows,
		notes,
	};
}

async function fetchMistralUsage(ctx: ExtensionContext): Promise<UsageData> {
	const { resolved, headers } = await resolveAuth(ctx, MISTRAL_PROVIDER_ID, MISTRAL_OFFICIAL_HOST);

	// The subscription call only supplies plan and pay-as-you-go metadata.
	const subscriptionPromise = fetchMistralSubscription(headers).catch(() => undefined);

	const response = await fetch(MISTRAL_BUDGET_URL, {
		headers,
		redirect: "error",
		signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
	});
	const text = (await response.text()).slice(0, MAX_BODY_BYTES);
	if (!response.ok) {
		throw new Error(`budget endpoint returned ${response.status} ${response.statusText}: ${firstLine(text)}`);
	}

	let body: unknown;
	try {
		body = JSON.parse(text);
	} catch {
		throw new Error("budget endpoint returned invalid JSON");
	}

	const budget = asRecord(body);
	if (!budget) throw new Error("budget endpoint response has no budget object");

	const subscription = await subscriptionPromise;
	const windows: UsageWindow[] = [];
	const notes: string[] = [];

	const entries = [
		{ key: "api", label: "API monthly", raw: asRecord(budget.api_budget) },
		{ key: "vibe", label: "Vibe monthly", raw: asRecord(budget.vibe_budget) },
	] as const;
	for (const entry of entries) {
		if (!entry.raw) continue;
		const result = mistralWindow(entry.key, entry.label, entry.raw, subscription);
		if (typeof result === "string") notes.push(result);
		else if (result) windows.push(result);
	}
	if (windows.length === 0) {
		notes.push("No monthly API or Vibe budget is available for this Mistral plan.");
	}

	const plan = mistralPlan(subscription);
	return {
		provider: MISTRAL_PROVIDER_ID,
		...(plan ? { plan } : {}),
		checkedAt: Date.now(),
		...(resolved.source ? { source: resolved.source } : {}),
		windows,
		notes,
	};
}

async function fetchMistralSubscription(headers: Record<string, string>): Promise<Record<string, unknown> | undefined> {
	const response = await fetch(MISTRAL_SUBSCRIPTION_URL, {
		headers,
		redirect: "error",
		signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
	});
	if (!response.ok) return undefined;
	const text = (await response.text()).slice(0, MAX_BODY_BYTES);
	try {
		return asRecord(JSON.parse(text));
	} catch {
		return undefined;
	}
}

function mistralWindow(
	key: string,
	label: string,
	raw: Record<string, unknown>,
	subscription: Record<string, unknown> | undefined,
): UsageWindow | string | undefined {
	const initialBudget = asNumber(raw.initial_budget);
	if (initialBudget !== undefined && initialBudget <= 0) {
		return `${label} allowance is zero.`;
	}

	const rawWindows = Array.isArray(raw.windows) ? raw.windows : [];
	const firstWindow = asRecord(rawWindows[0]);
	const rawPercent = asNonNegativeNumber(raw.usage_percentage) ?? asNonNegativeNumber(firstWindow?.usage_percentage);
	if (rawPercent === undefined) {
		return `${label} budget returned no usable percentage.`;
	}

	const resetsAt = asTimestamp(raw.reset_at) ?? asTimestamp(firstWindow?.resets_at);
	const currency = typeof raw.currency === "string" ? cleanText(raw.currency) : undefined;
	const amount = initialBudget ?? asNumber(firstWindow?.amount);
	const used = asNumber(firstWindow?.used);
	let detail: string | undefined;
	if (currency && amount !== undefined && used !== undefined) {
		detail = `${formatMoney(used, currency)} / ${formatMoney(amount, currency)}`;
	}

	const paygEnabled =
		typeof raw.payg_enabled === "boolean"
			? raw.payg_enabled
			: key === "api"
				? subscription?.payg_enabled
				: subscription?.vibe_payg_enabled;
	const status = rawPercent >= 100 ? (paygEnabled === true ? "over allowance" : "exhausted") : "ok";

	return {
		key,
		label,
		status,
		usedPercent: Math.min(100, rawPercent),
		...(resetsAt !== undefined ? { resetsAt } : {}),
		...(detail ? { detail } : {}),
	};
}

function mistralPlan(subscription: Record<string, unknown> | undefined): string | undefined {
	if (!subscription) return undefined;
	if (subscription.enterprise === true) return "Enterprise";
	const raw = typeof subscription.plan_name === "string" ? cleanText(subscription.plan_name) : "";
	if (!raw) return undefined;
	return MISTRAL_PLAN_NAMES[raw.toUpperCase()] ?? raw;
}

async function resolveAuth(ctx: ExtensionContext, providerId: ProviderId, officialHost: string) {
	const resolved = await ctx.modelRegistry.getProviderAuth(providerId);
	if (!resolved) {
		throw new Error(`no ${providerId} credentials configured; run "pi auth login ${providerId}"`);
	}

	// Never send the credential to a non-official origin.
	const origins = [resolved.auth.baseUrl, ctx.modelRegistry.getProvider(providerId)?.baseUrl];
	for (const baseUrl of origins) {
		if (!baseUrl) continue;
		const host = hostOf(baseUrl);
		if (host !== officialHost) {
			throw new Error(`refusing to send credentials to ${baseUrl}; ${providerId} auth must use ${officialHost}`);
		}
	}

	const headers: Record<string, string> = {};
	for (const [name, value] of Object.entries(resolved.auth.headers ?? {})) {
		if (typeof value === "string") headers[name] = value;
	}
	const authorization =
		headerValue(headers, "authorization") ?? (resolved.auth.apiKey ? `Bearer ${resolved.auth.apiKey}` : undefined);
	if (!authorization) throw new Error(`${providerId} credentials resolved without an API key or Authorization header`);
	if (!headerValue(headers, "authorization")) headers.Authorization = authorization;
	if (!headerValue(headers, "user-agent")) headers["User-Agent"] = "pi-usage";

	return { resolved, headers };
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
	if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
	return value as Record<string, unknown>;
}

function asNumber(value: unknown): number | undefined {
	if (typeof value !== "number" || !Number.isFinite(value)) return undefined;
	return value;
}

function asNonNegativeNumber(value: unknown): number | undefined {
	const number = asNumber(value);
	return number !== undefined && number >= 0 ? number : undefined;
}

function asPercent(value: unknown): number | undefined {
	const number = asNonNegativeNumber(value);
	return number === undefined ? undefined : Math.min(100, number);
}

function asTimestamp(value: unknown): number | undefined {
	if (typeof value === "number" && Number.isFinite(value)) return value > 1e12 ? value : value * 1_000;
	if (typeof value !== "string" || !value.trim()) return undefined;
	const parsed = Date.parse(value);
	return Number.isNaN(parsed) ? undefined : parsed;
}

function hostOf(baseUrl: string): string | undefined {
	try {
		return new URL(baseUrl).hostname.toLowerCase();
	} catch {
		return undefined;
	}
}

function headerValue(headers: Record<string, string>, name: string): string | undefined {
	for (const [key, value] of Object.entries(headers)) {
		if (key.toLowerCase() === name.toLowerCase() && value) return value;
	}
	return undefined;
}

function cleanText(value: string): string {
	return value.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 60);
}

function formatMoney(value: number, currency: string): string {
	const amount = value.toFixed(2);
	switch (currency.toUpperCase()) {
		case "USD":
			return `$${amount}`;
		case "EUR":
			return `€${amount}`;
		case "GBP":
			return `£${amount}`;
		default:
			return `${amount} ${currency}`;
	}
}

function firstLine(text: string): string {
	const line = text.split("\n", 1)[0]?.trim() ?? "";
	return line.length > 120 ? `${line.slice(0, 117)}...` : line || "(empty body)";
}

function clock(epochMs: number): string {
	return new Date(epochMs).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
}

function countdown(resetsAt: number | undefined, now: number): string | undefined {
	if (resetsAt === undefined || !Number.isFinite(resetsAt)) return undefined;
	const totalMinutes = Math.ceil((resetsAt - now) / 60_000);
	if (totalMinutes <= 0) return "resets due";
	const days = Math.floor(totalMinutes / 1_440);
	const hours = Math.floor((totalMinutes % 1_440) / 60);
	const minutes = totalMinutes % 60;
	if (days > 0) return `resets in ${days}d${hours > 0 ? ` ${hours}h` : ""}`;
	if (hours > 0) return `resets in ${hours}h${minutes > 0 ? ` ${minutes}m` : ""}`;
	return `resets in ${minutes}m`;
}

function bar(usedPercent: number): string {
	const segments = 12;
	const filled = Math.round(((100 - usedPercent) / 100) * segments);
	return `${"█".repeat(filled)}${"░".repeat(segments - filled)} ${(100 - usedPercent).toFixed(0)}% left`;
}

function errorMessage(error: unknown): string {
	if (error instanceof Error) {
		return error.name === "TimeoutError" ? `timed out after ${FETCH_TIMEOUT_MS / 1_000}s` : error.message;
	}
	return String(error);
}
