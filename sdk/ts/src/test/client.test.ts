import assert from "node:assert/strict";
import test from "node:test";
import {
  AstroPerpClient,
  ONYX_PERP_PRESET,
  ceilDivBigInt,
  estimateExecutionPrice,
  estimateLiquidationPrice,
  estimatePositionEquity,
  floorDivBigInt,
  formatFixedBigInt,
  parseFixedBigInt,
  unwrapGnoStringResult,
} from "../index.js";

test("signed floorDivBigInt and ceilDivBigInt behave mathematically", () => {
  assert.equal(floorDivBigInt(-10n, 3n), -4n);
  assert.equal(ceilDivBigInt(-10n, 3n), -3n);
  assert.equal(floorDivBigInt(10n, 3n), 3n);
  assert.equal(ceilDivBigInt(10n, 3n), 4n);
  assert.equal(formatFixedBigInt(-123456789n, 8), "-1.23456789");
  assert.equal(parseFixedBigInt("12.34", 6), 12_340_000n);
});

test("execution price & liquidation preview match on-chain formulas", () => {
  const { execPrice, impactBps } = estimateExecutionPrice({
    oraclePrice: 50_000_00000000n,
    longOI: 0n,
    shortOI: 0n,
    sizeDeltaUSD: 100_000_00000000n,
    isLong: true,
    isIncrease: true,
    skewScaleUSD: 1_000_000_00000000n,
  });
  assert.equal(impactBps, 500n);
  assert.equal(execPrice, 52_500_00000000n);

  const eq = estimatePositionEquity({
    side: "LONG",
    collateralDenom: "ugnot",
    collateralAmt: 1_000_000_000n,
    sizeUSD: 100_00000000n,
    sizeBase: 2500_00000000n,
    markPrice: 4_000_000n,
    takerFeeBps: 10n,
    gnotPriceUSD: 4_000_000n,
    ugnotFactorBps: 8500n,
  });
  assert.equal(eq.collateralUSD, 34_00000000n);

  const liq = estimateLiquidationPrice({
    side: "LONG",
    collateralUSD: 1_000_00000000n,
    sizeUSD: 10_000_00000000n,
    sizeBase: 20_000_000n,
    maintMarginBps: 150n,
    takerFeeBps: 6n,
  });
  assert.ok(liq > 45_000_00000000n && liq < 46_000_00000000n);
});

test("Adena multi-message builder approves lpVaultAddress (not engine) and sums ugnot", () => {
  const cli = AstroPerpClient.forOnyx();
  const vaultAddr = "g1vaultaddress00000000000000000000000000";

  const ausdcMsgs = cli.buildApproveAndCreateOrder({
    caller: "g1trader",
    lpVaultAddress: vaultAddr,
    marketID: "BTC-USD",
    side: "LONG",
    orderType: "MARKET",
    reduceOnly: false,
    collateralDenom: "ausdc",
    collateralDelta: 1_000_000_000n,
    sizeDeltaUSD: 10_000_00000000n,
    acceptablePrice: 52_000_00000000n,
  });
  assert.equal(ausdcMsgs.length, 2);
  assert.equal(ausdcMsgs[0].value.pkg_path, ONYX_PERP_PRESET.ausdcRealm);
  assert.equal(ausdcMsgs[0].value.func, "Approve");
  assert.equal(ausdcMsgs[0].value.args[0], vaultAddr);
  assert.equal(ausdcMsgs[1].value.send, "100000ugnot");

  const ugnotMsgs = cli.buildApproveAndCreateOrder({
    caller: "g1trader",
    lpVaultAddress: vaultAddr,
    marketID: "GNOT-USD",
    side: "LONG",
    orderType: "MARKET",
    reduceOnly: false,
    collateralDenom: "ugnot",
    collateralDelta: 1_000_000_000n,
    sizeDeltaUSD: 100_00000000n,
    acceptablePrice: 4_500_000n,
    execFeeUgnot: 100_000n,
  });
  assert.equal(ugnotMsgs.length, 1);
  assert.equal(ugnotMsgs[0].value.send, "1000100000ugnot");
  assert.equal(unwrapGnoStringResult('("{\\"ok\\":true}" string)'), '{"ok":true}');
});

test("preset, validation, reduceOnly collateral zeroing, and gnokey command escaping", async () => {
  assert.equal(ONYX_PERP_PRESET.rpcUrl, "https://gno.rpc.testnet.cumulo.me:443");
  assert.ok(ONYX_PERP_PRESET.engineRealm.endsWith("/astroperp_v2/engine"));
  assert.ok(ONYX_PERP_PRESET.vaultRealm.endsWith("/astroperp_v2/lp_vault"));
  assert.ok(ONYX_PERP_PRESET.ausdcRealm.endsWith("/astroperp_v2/ausdc"));
  assert.ok(ONYX_PERP_PRESET.adapterRealm.endsWith("/astroperp_v2/oracle_adapter"));

  const cli = AstroPerpClient.forOnyx();
  const reduceMsgs = cli.buildApproveAndCreateOrder({
    caller: "g1trader",
    lpVaultAddress: "g1vault",
    marketID: "BTC-USD",
    side: "LONG",
    orderType: "MARKET",
    reduceOnly: true,
    collateralDenom: "ausdc",
    collateralDelta: 500_000n,
    sizeDeltaUSD: 1_000_00000000n,
    acceptablePrice: 49_000_00000000n,
  });
  assert.equal(reduceMsgs.length, 1);
  assert.equal(reduceMsgs[0].value.args[5], "0");

  assert.throws(() =>
    cli.buildApproveAndCreateOrder({
      caller: "g1trader",
      lpVaultAddress: "g1vault",
      marketID: "BTC-USD",
      side: "LONG",
      orderType: "MARKET",
      reduceOnly: false,
      collateralDenom: "ausdc",
      collateralDelta: -1n,
      sizeDeltaUSD: 100n,
      acceptablePrice: 100n,
    })
  );
  assert.throws(() => cli.buildWithdrawLP({ caller: "g1t", sharesAlp: -1n, minOutAusdc: 0n, packedBatchObs: "" }));
  await assert.rejects(() => cli.getPendingOrders(-1, 10));
  await assert.rejects(() => cli.getRecentTrades(1.5));

  assert.throws(() => formatFixedBigInt(100n, -1));
  assert.throws(() => formatFixedBigInt(100n, 37));
  assert.throws(() => formatFixedBigInt(100n, 2.5));

  const cmd = cli.buildGnokeyCallCommand({
    pkgPath: ONYX_PERP_PRESET.engineRealm,
    func: "CancelOrder",
    args: ["1"],
    keyName: 'my$(id)"key',
  });
  assert.ok(cmd.includes(" -broadcast "));
  assert.ok(cmd.includes('"my\\$(id)\\"key"'));

  const origFetch = globalThis.fetch;
  try {
    let seenUrl = "";
    globalThis.fetch = (async (input: string | URL | Request) => {
      seenUrl = String(input);
      return new Response(
        JSON.stringify({
          feed_id: "BTC/USD",
          decimals: 8,
          mark_price: 50000_00000000,
          bid_price: 49999_00000000,
          ask_price: 50001_00000000,
          timestamp: 105,
          threshold: 3,
          signer_count: 3,
          quorum_met: true,
          packed_observations: "obs",
        }),
        { status: 200 }
      );
    }) as typeof fetch;
    const tk = await cli.fetchTickAfter("BTC/USD", 100, 125);
    assert.equal(tk.timestamp, 105);
    assert.ok(seenUrl.includes("after_ts=100") && seenUrl.includes("max_ts=125"));

    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ quorum_met: false, packed_observations: "obs", timestamp: 105 }), {
        status: 200,
      })) as typeof fetch;
    await assert.rejects(() => cli.fetchTickAfter("BTC/USD", 100, 125), /quorum/i);

    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ quorum_met: true, packed_observations: "obs", timestamp: 100 }), {
        status: 200,
      })) as typeof fetch;
    await assert.rejects(() => cli.fetchTickAfter("BTC/USD", 100, 125), /strictly after/i);
  } finally {
    globalThis.fetch = origFetch;
  }
});
