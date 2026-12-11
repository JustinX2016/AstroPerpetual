import type { AdenaAccount } from "../types/perp";

interface AdenaResponse<T = unknown> {
  code: number;
  status: string;
  type: string;
  message: string;
  data: T;
}

interface AdenaProvider {
  AddEstablish(name: string): Promise<AdenaResponse>;
  GetAccount(): Promise<AdenaResponse<AdenaAccount>>;
  SwitchNetwork?(chainId: string): Promise<AdenaResponse>;
  DoContract(params: {
    messages: Array<{
      type: string;
      value: {
        caller: string;
        send: string;
        pkg_path: string;
        func: string;
        args: string[];
      };
    }>;
    gasFee: number;
    gasWanted: number;
    memo?: string;
  }): Promise<AdenaResponse<{ hash?: string }>>;
}

export interface AdenaCallMessage {
  caller: string;
  pkgPath: string;
  func: string;
  args: string[];
  send?: string;
}

declare global {
  interface Window {
    adena?: AdenaProvider;
  }
}

const VALID_COINS_RE = /^\d+[a-z][a-z0-9/]{1,63}(,\d+[a-z][a-z0-9/]{1,63})*$/;

export function validateSendCoins(send: string | undefined): string {
  const clean = (send ?? "").trim();
  if (!clean) return "";
  if (!VALID_COINS_RE.test(clean)) {
    throw new Error(`Invalid send coin format: "${send}"`);
  }
  return clean;
}

export function isAdenaInstalled(): boolean {
  return typeof window !== "undefined" && typeof window.adena !== "undefined";
}

export async function connectAdena(siteName = "AstroPerp"): Promise<AdenaAccount> {
  if (!window.adena) {
    throw new Error("Adena Wallet extension is not installed.");
  }
  const est = await window.adena.AddEstablish(siteName);
  if (est.code !== 0 && est.code !== 4001 && est.status !== "success") {
    if (est.message && !est.message.toLowerCase().includes("already")) {
      throw new Error(est.message);
    }
  }
  const acc = await window.adena.GetAccount();
  if (!acc?.data?.address) {
    throw new Error(acc?.message || "Failed to fetch Adena account.");
  }
  return acc.data;
}

export async function switchAdenaNetwork(chainId: string): Promise<void> {
  if (!window.adena?.SwitchNetwork) return;
  try {
    await window.adena.SwitchNetwork(chainId);
  } catch {
    // User can switch manually inside Adena popup.
  }
}

export async function executeContractMessagesViaAdena(params: {
  messages: AdenaCallMessage[];
  gasFee?: number;
  gasWanted?: number;
  memo?: string;
}): Promise<string> {
  if (!window.adena) {
    throw new Error("Adena Wallet is not installed. Copy the gnokey CLI command instead.");
  }
  if (!params.messages.length) {
    throw new Error("At least one message is required.");
  }
  const res = await window.adena.DoContract({
    messages: params.messages.map((m) => ({
      type: "/vm.m_call",
      value: {
        caller: m.caller,
        send: validateSendCoins(m.send),
        pkg_path: m.pkgPath,
        func: m.func,
        args: m.args,
      },
    })),
    gasFee: params.gasFee ?? 1_000_000,
    gasWanted: params.gasWanted ?? 60_000_000,
    memo: params.memo ?? "AstroPerp",
  });
  if (res.code !== 0 && res.status !== "success") {
    throw new Error(res.message || "Adena transaction rejected.");
  }
  return res.data?.hash || "submitted";
}

function escapeShellArg(value: string): string {
  if (/[\0\r\n]/.test(value)) {
    throw new Error("Shell CLI arguments cannot contain NUL or newline characters.");
  }
  return value.replace(/[\\"`$]/g, "\\$&");
}

export function buildGnokeyCallCommand(params: {
  remote: string;
  chainId: string;
  pkgPath: string;
  func: string;
  args: string[];
  send?: string;
  keyName?: string;
}): string {
  const parts = [
    "gnokey maketx call",
    `-pkgpath "${escapeShellArg(params.pkgPath)}"`,
    `-func "${escapeShellArg(params.func)}"`,
  ];
  const cleanSend = validateSendCoins(params.send);
  if (cleanSend) parts.push(`-send "${escapeShellArg(cleanSend)}"`);
  for (const a of params.args) parts.push(`-args "${escapeShellArg(a)}"`);
  const keyArg = params.keyName ? `"${escapeShellArg(params.keyName)}"` : "<your-key>";
  parts.push(
    "-gas-fee 1000000ugnot",
    "-gas-wanted 60000000",
    "-max-deposit 10000000ugnot",
    "-broadcast",
    `-chainid "${escapeShellArg(params.chainId)}"`,
    `-remote "${escapeShellArg(params.remote)}"`,
    keyArg
  );
  return parts.join(" ");
}
