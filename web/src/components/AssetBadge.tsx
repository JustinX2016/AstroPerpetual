import { useEffect, useState } from "react";

interface AssetBadgeProps {
  symbol: string;
  size?: number;
}

interface AssetTheme {
  iconSrc?: string;
  bg: string;
  fg: string;
  ring: string;
}

const COLORS: Record<string, AssetTheme> = {
  BTC: {
    iconSrc: "/tokens/btc.svg",
    bg: "rgba(247, 147, 26, 0.14)",
    fg: "#f7931a",
    ring: "rgba(247, 147, 26, 0.42)",
  },
  ETH: {
    iconSrc: "/tokens/eth.svg",
    bg: "rgba(98, 126, 234, 0.16)",
    fg: "#8fa8ff",
    ring: "rgba(98, 126, 234, 0.45)",
  },
  ATOM: {
    iconSrc: "/tokens/atom.svg",
    bg: "rgba(80, 100, 187, 0.16)",
    fg: "#93c5fd",
    ring: "rgba(111, 130, 224, 0.42)",
  },
  GNOT: {
    iconSrc: "/tokens/gnot.svg",
    bg: "#090b10",
    fg: "#ffffff",
    ring: "rgba(8, 71, 247, 0.55)",
  },
  USDC: {
    iconSrc: "/tokens/usdc.svg",
    bg: "rgba(39, 117, 202, 0.16)",
    fg: "#60a5fa",
    ring: "rgba(39, 117, 202, 0.45)",
  },
  AUSDC: {
    iconSrc: "/tokens/usdc.svg",
    bg: "rgba(16, 185, 129, 0.15)",
    fg: "#10b981",
    ring: "rgba(16, 185, 129, 0.48)",
  },
  AUSD: {
    iconSrc: "/tokens/usdc.svg",
    bg: "rgba(6, 182, 212, 0.16)",
    fg: "#22d3ee",
    ring: "rgba(34, 211, 238, 0.48)",
  },
  AUSDB: {
    iconSrc: "/tokens/usdc.svg",
    bg: "rgba(6, 182, 212, 0.16)",
    fg: "#22d3ee",
    ring: "rgba(34, 211, 238, 0.48)",
  },
};

function TokenCircle({ token, size }: { token: string; size: number }) {
  const [imgErr, setImgErr] = useState(false);

  useEffect(() => {
    setImgErr(false);
  }, [token]);
  const c = COLORS[token] ?? {
    bg: "rgba(148, 163, 184, 0.14)",
    fg: "#f4f6fb",
    ring: "rgba(148, 163, 184, 0.32)",
  };
  const label = token.length <= 2 ? token : token.slice(0, 1);
  const iconDim = Math.max(11, Math.round(size * 0.68));

  return (
    <span
      style={{
        width: size,
        height: size,
        borderRadius: "50%",
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        background: c.bg,
        color: c.fg,
        border: `1px solid ${c.ring}`,
        fontFamily: "var(--font-mono)",
        fontSize: Math.max(8, Math.round(size * 0.44)),
        fontWeight: 700,
        lineHeight: 1,
        flexShrink: 0,
        overflow: "hidden",
      }}
    >
      {c.iconSrc && !imgErr ? (
        <img
          src={c.iconSrc}
          alt={token}
          width={iconDim}
          height={iconDim}
          className="official-token-icon"
          onError={() => setImgErr(true)}
        />
      ) : (
        label
      )}
    </span>
  );
}

const USD_QUOTES = new Set(["", "USD", "USDC", "AUSDC", "AUSD", "AUSDB"]);

export function AssetBadge({ symbol, size = 22 }: AssetBadgeProps) {
  const segs = symbol.split(/[-/]/).map((s) => s.trim().toUpperCase());
  const base = segs[0] || "USD";
  const quote = segs[1] || "";

  if (quote && !USD_QUOTES.has(quote)) {
    const legSize = Math.max(14, Math.round(size * 0.86));
    return (
      <span className="v2-dual-badge" aria-hidden="true" style={{ width: Math.round(legSize * 1.58), height: legSize }}>
        <TokenCircle key={base} token={base} size={legSize} />
        <TokenCircle key={quote} token={quote} size={legSize} />
      </span>
    );
  }

  return (
    <span aria-hidden="true" style={{ display: "inline-flex", flexShrink: 0 }}>
      <TokenCircle key={base} token={base} size={size} />
    </span>
  );
}

export function AstroLogo({ size = 18 }: { size?: number }) {
  return (
    <span className="brand-mark" aria-hidden="true">
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
        <path d="M12 2.5L21.5 12L12 21.5L2.5 12L12 2.5Z" stroke="#60a5fa" strokeWidth="1.9" />
        <path d="M12 7L17 12L12 17L7 12L12 7Z" fill="rgba(8, 71, 247, 0.35)" stroke="#f4f6fb" strokeWidth="1.25" />
        <circle cx="12" cy="12" r="2" fill="#22d3ee" />
      </svg>
    </span>
  );
}
