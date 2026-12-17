import assert from "node:assert/strict";
import test from "node:test";
import {
  AstroPerpClient,
  MAINNET_AUSD_PERP_PRESET,
  MAINNET_PERP_PRESET,
  ONYX_PERP_PRESET,
  ceilDivBigInt,
  computePnLShareCloseFee,
  computeRatioPrice,
  estimateExecutionPrice,
  estimateLiquidationPrice,
  estimatePositionEquity,
  evaluatePosition,
  floorDivBigInt,
  formatFixedBigInt,
  parseFixedBigInt,
  priceFromSkewRange,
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
  assert.equal(ausdcMsgs[1].value.send, "1200000ugnot");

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
  assert.ok(ONYX_PERP_PRESET.engineRealm.endsWith("/astroperp_v3/engine"));
  assert.ok(ONYX_PERP_PRESET.vaultRealm.endsWith("/astroperp_v3/lp_vault"));
  assert.ok(ONYX_PERP_PRESET.ausdcRealm.endsWith("/astroperp_v3/ausdc"));
  assert.ok(ONYX_PERP_PRESET.adapterRealm.endsWith("/astroperp_v3/oracle_adapter"));
  assert.equal(MAINNET_PERP_PRESET.chainId, "gnoland-1");
  assert.equal(MAINNET_PERP_PRESET.engineRealm, "gno.land/r/nym-astro000/astroperp_v2/engine");
  assert.equal(MAINNET_PERP_PRESET.boltUrl, "https://astroteam.site/api/mainnet/bolt");
  assert.equal(AstroPerpClient.forMainnet().config.chainId, "gnoland-1");
  assert.equal(MAINNET_AUSD_PERP_PRESET.chainId, "gnoland-1");
  assert.equal(MAINNET_AUSD_PERP_PRESET.engineRealm, "gno.land/r/nym-astro000/astroperp_v3/engine");
  assert.equal(MAINNET_AUSD_PERP_PRESET.vaultRealm, "gno.land/r/nym-astro000/astroperp_v3/lp_vault");
  assert.equal(MAINNET_AUSD_PERP_PRESET.ausdcRealm, "gno.land/r/nym-astro000/astrousd_beta/ausd");
  assert.equal(MAINNET_AUSD_PERP_PRESET.quoteSymbol, "aUSDb");
  assert.equal(AstroPerpClient.forMainnetAusd().config.ausdcRealm, "gno.land/r/nym-astro000/astrousd_beta/ausd");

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
    args: ["1", "-50"],
    keyName: 'my$(id)"key',
  });
  assert.ok(cmd.includes(" -broadcast "));
  assert.ok(cmd.includes('-args="1" -args="-50"'));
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

test("v3.1 math, builders, amount>0 guards, and RPC failover", async () => {
  assert.equal(computeRatioPrice(3_000_00000000n, 60_000_00000000n), 5_000_000n);
  assert.equal(computePnLShareCloseFee(10_000_00000000n, 500_00000000n, 6n, 2000n), 100_00000000n);
  assert.equal(computePnLShareCloseFee(10_000_00000000n, -50_00000000n, 6n, 2000n), 6_00000000n);

  const skewRes = priceFromSkewRange(50_000_00000000n, 0n, 100_000_00000000n, 1_000_000_00000000n, true);
  assert.equal(skewRes.execPrice, 52_500_00000000n);

  const evalRes = evaluatePosition({
    side: "LONG",
    collateralDenom: "ausdc",
    collateralAmt: 230_000000n,
    sizeUSD: 10_000_00000000n,
    sizeBase: 20_000_000n,
    markPrice: 50_000_00000000n,
    maintMarginBps: 150n,
    takerFeeBps: 6n,
    softLiqFactorBps: 15000n,
    borrowOwedUSD: 5_00000000n,
  });
  assert.equal(evalRes.isLiquidatable, false);
  assert.equal(evalRes.isSoftLiquidatable, true);

  const cli = AstroPerpClient.forOnyx();
  assert.throws(() => cli.buildApproveAusdc("g1a", "g1v", 0n), /> 0/);
  assert.throws(() => cli.buildWithdrawLP({ caller: "g1a", sharesAlp: 0n, minOutAusdc: 0n, packedBatchObs: "" }), /> 0/);

  const pnlOrder = cli.buildPlaceOrderWithFeeMode({
    caller: "g1trader",
    lpVaultAddress: "g1vault",
    marketID: "ETH-BTC",
    side: "LONG",
    orderType: "MARKET",
    reduceOnly: false,
    collateralDenom: "ausdc",
    collateralDelta: 100_000000n,
    sizeDeltaUSD: 500_00000000n,
    acceptablePrice: 6_000_000n,
  });
  assert.equal(pnlOrder[1].value.func, "CreateOrderWithFeeMode");
  assert.equal(pnlOrder[1].value.args[9], "PNL_SHARE");

  const reqDep = cli.buildRequestLPDeposit({
    caller: "g1lp",
    lpVaultAddress: "g1vault",
    tranche: "SENIOR",
    amountAusdc: 5_000_000n,
  });
  assert.equal(reqDep[1].value.func, "RequestLPDeposit");
  assert.equal(reqDep[1].value.args[0], "SENIOR");

  const reqW = cli.buildRequestLPWithdraw({ caller: "g1lp", tranche: "JUNIOR", shares: 1_000_000n });
  assert.equal(reqW[0].value.func, "RequestLPWithdraw");

  const cancelLP = cli.buildCancelExpiredLPRequest("g1lp", 77);
  assert.equal(cancelLP[0].value.func, "CancelExpiredLPRequest");

  const claim = cli.buildClaimUnpaidProfit("g1trader");
  assert.equal(claim[0].value.pkg_path, ONYX_PERP_PRESET.vaultRealm);
  assert.equal(claim[0].value.func, "ClaimUnpaidProfit");

  const rfqMsgs = cli.buildFillRFQQuote({
    caller: "g1taker",
    lpVaultAddress: "g1vault",
    fillSizeUSD: 10_000_000000n,
    takerReduceOnly: false,
    takerCollateralDelta: 2_000_000n,
    quote: {
      signed: true,
      indicative: false,
      chain_id: "onyx-1",
      engine_realm: ONYX_PERP_PRESET.engineRealm,
      market_id: "BTC-USD",
      maker: "g1maker",
      maker_is_buy: false,
      maker_reduce_only: false,
      maker_collateral_bps: 2000,
      quote_price: 50_000_00000000,
      oracle_price: 50_000_00000000,
      spread_bps: 4,
      max_size_usd: 10_000_000000,
      min_size_usd: 1_000_000000,
      nonce: 42,
      expiry: 1_800_000_000,
      bound_taker: "g1taker",
      digest_hex: "ab".repeat(32),
      sig_hex: "cd".repeat(64),
      packed_feed_obs: "obs-btc",
    },
  });
  assert.equal(rfqMsgs.length, 2);
  assert.equal(rfqMsgs[1].value.func, "FillRFQQuote");

  // RPC failover verification
  const origFetch = globalThis.fetch;
  try {
    const called: string[] = [];
    globalThis.fetch = (async (input: string | URL | Request) => {
      const u = String(input);
      called.push(u);
      if (u.includes("cumulo")) return new Response("bad gw", { status: 502 });
      const b64 = Buffer.from(`("{\\"chain_id\\":\\"onyx-1\\"}" string)`).toString("base64");
      return new Response(JSON.stringify({ result: { response: { ResponseBase: { Data: b64 } } } }), { status: 200 });
    }) as typeof fetch;
    const st = await cli.getState();
    assert.equal(st.chain_id, "onyx-1");
    assert.equal(called.length, 2);
    assert.ok(called[1].includes("itrocket"));
  } finally {
    globalThis.fetch = origFetch;
  }
});
