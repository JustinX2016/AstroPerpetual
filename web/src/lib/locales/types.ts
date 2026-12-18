export type Locale = "en" | "zh" | "vi" | "tr";

export const DEFAULT_LOCALE: Locale = "en";

export const LOCALE_OPTIONS: Array<{
  code: Locale;
  short: string;
  nativeLabel: string;
  nameEn: string;
}> = [
  { code: "en", short: "EN", nativeLabel: "English", nameEn: "English" },
  { code: "zh", short: "中文", nativeLabel: "简体中文", nameEn: "Chinese (Simplified)" },
  { code: "vi", short: "VI", nativeLabel: "Tiếng Việt", nameEn: "Vietnamese" },
  { code: "tr", short: "TR", nativeLabel: "Türkçe", nameEn: "Turkish" },
];

export interface GuidePin {
  num: number;
  xPct: number;
  yPct: number;
  label: string;
  detail: string;
}

export interface GuideStepContent {
  id: string;
  num: string;
  title: string;
  shortTitle: string;
  duration: string;
  badge: string;
  image: string;
  summary: string;
  instructions: string[];
  tip: string;
  warning?: string;
  actionLabel: string;
  actionKind: "onboarding" | "trade" | "tab";
  actionTarget?: string;
  pins: GuidePin[];
}

export interface Messages {
  nav: {
    overview: string;
    trade: string;
    markets: string;
    vault: string;
    portfolio: string;
    guide: string;
    more: string;
    searchHint: string;
    searchAria: string;
    selectNetwork: string;
    faucetBtn: string;
    faucetTitleReady: string;
    faucetTitleOnboard: string;
    connectAdena: string;
    telemetryTitle: string;
    langLabel: string;
    mintPrefix: string;
    displaySettings: string;
    densityLabel: string;
    densityComfort: string;
    densityCompact: string;
    paletteLabel: string;
    paletteClassic: string;
    paletteColorblind: string;
    moreItems: {
      guide: { label: string; desc: string };
      rewards: { label: string; desc: string };
      leaderboard: { label: string; desc: string };
      docs: { label: string; desc: string };
      status: { label: string; desc: string };
      solvency: { label: string; desc: string };
    };
    netLabels: {
      mainnet: string;
      onyx: string;
      onyxV2: string;
      onyxV1: string;
      local: string;
    };
  };
  titles: {
    home: string;
    trade: string;
    markets: string;
    vault: string;
    portfolio: string;
    guide: string;
    rewards: string;
    leaderboard: string;
    docs: string;
    status: string;
    solvency: string;
  };
  guide: {
    eyebrow: string;
    title: string;
    subtitle: string;
    progressLabel: string;
    completedCountSuffix: string;
    setupCta: string;
    resetProgress: string;
    stepPrefix: string;
    markDone: string;
    doneBadge: string;
    zoomBtn: string;
    pinPrompt: string;
    instructionsTitle: string;
    tipLabel: string;
    warningLabel: string;
    prevBtn: string;
    completeNextBtn: string;
    nextBtn: string;
    allStepsEyebrow: string;
    allStepsTitle: string;
    openStepLabel: string;
    closeLightbox: string;
    steps: GuideStepContent[];
  };
  home: {
    heroLiveOn: string;
    heroOffline: string;
    heroTitleTop: string;
    heroTitleAccent: string;
    heroTitleSub: string;
    heroDesc: string;
    pill1: string;
    pill2: string;
    pill3: string;
    ctaStartTrading: string;
    ctaEarnVault: string;
    ctaGuide: string;
    ctaFaucet: string;
    stageTitle: string;
    stageClickHint: string;
    stageAll: string;
    stageUsd: string;
    stageRatio: string;
    stagePreviewMark: string;
    stageOpenFee: string;
    stageTradeBtn: string;
    kpiLpTitle: string;
    kpiSolvencyTitle: string;
    kpiRebateTitle: string;
    kpiRebateSub: string;
    kpiOracleTitle: string;
    ecoLabel: string;
    marketsEyebrow: string;
    marketsTitle: string;
    thMarket: string;
    thOracleMark: string;
    thTrend: string;
    thMaxLev: string;
    thV2Modules: string;
    thFunding1h: string;
    thOiCap: string;
    thAction: string;
    tradeBtn: string;
    simFeesEyebrow: string;
    simSoftEyebrow: string;
    simFeesTitle: string;
    simSoftTitle: string;
    simTabFees: string;
    simTabSoft: string;
    simNotionalLabel: string;
    scenWin: string;
    scenLoss: string;
    scenCounter: string;
    calcFlatTitle: string;
    calcFlatDesc: string;
    calcPnlTitle: string;
    calcRebateTitle: string;
    calcRebateDesc: string;
    rebateBoxBadge: string;
    rebateBoxCta: string;
    softMoveLabel: string;
    softLev10: string;
    softLev20: string;
    softTradTitle: string;
    softV2Title: string;
    softFootnote: string;
    bentoEyebrow: string;
    bentoTitle: string;
    bentoSub: string;
    bentoCowTitle: string;
    bentoCowDesc: string;
    bentoPnlTitle: string;
    bentoPnlDesc: string;
    bentoRatioTitle: string;
    bentoRatioDesc: string;
    bentoSkewTitle: string;
    bentoSkewDesc: string;
    bentoSoftTitle: string;
    bentoSoftDesc: string;
    bentoPorTitle: string;
    bentoPorDesc: string;
    vaultEyebrow: string;
    vaultTitle: string;
    vaultSub: string;
    vaultExploreCta: string;
    vaultSplitTitle: string;
    vaultJuniorTitle: string;
    vaultJuniorDesc: string;
    vaultSeniorTitle: string;
    vaultSeniorDesc: string;
    pipeEyebrow: string;
    pipeTitle: string;
    pipeSteps: Array<{
      num: string;
      title: string;
      subtitle: string;
      entrypoint: string;
      boundPill: string;
      protection: string;
      detail: string;
    }>;
    compEyebrow: string;
    compTitle: string;
    compCap: string;
    compLegacy: string;
    compCex: string;
    compRows: Array<{ cap: string; astro: string; legacy: string; cex: string }>;
    topoTitle: string;
    topoCtaDocs: string;
    realmsTitle: string;
    realmsDiag: string;
    realmsSetup: string;
    solvEyebrow: string;
    solvTitle: string;
    solvDesc: string;
    solvBadgePreAudit: string;
    solvInspectBtn: string;
    solvSecurityBtn: string;
    solvBackingLabel: string;
    solvAssetsLabel: string;
    solvInsuranceLabel: string;
    solvRebateLabel: string;
    solvDigestLabel: string;
    roadEyebrow: string;
    roadTitle: string;
    roadPhases: Array<{ phase: string; badge: string; title: string; desc: string }>;
    faqEyebrow: string;
    faqTitle: string;
    faqDocsBtn: string;
    faqOnboardCta: string;
    faqItems: Array<{ q: string; a: string; onboardCta?: boolean }>;
    ctaEyebrow: string;
    ctaTitle: string;
    ctaStep1: string;
    ctaStep2: string;
    ctaStep3: string;
    ctaLaunch: string;
    ctaSetup: string;
    ctaConnect: string;
    mainnetRealmsTitle: string;
    mainnetPreAudit: string;
    mainnetOnboarding: string;
    mainnetCtaTitle: string;
    mainnetStep3Prefix: string;
    walletSetupGuide: string;
    footerTagline: string;
    footerDisclaimer: string;
    footerColProduct: string;
    footerColProtocol: string;
    footerColDevs: string;
    footerLegalTerms: string;
    footerLegalRisk: string;
    footerLegalSecurity: string;
    footerFaucetGuide: string;
    footerBottomLeft: string;
    footerBottomRight: string;
  };
  modals: {
    onboarding: {
      eyebrow: string;
      titlePrefix: string;
      readySuffix: string;
      step1Title: string;
      step1Detected: string;
      step1Missing: string;
      step1BtnHave: string;
      step1BtnInstall: string;
      step2TitlePrefix: string;
      step2ConnectBtn: string;
      step3Title: string;
      step3Btn: string;
      step4Title: string;
      step4Btn: string;
      footPill: string;
      launchBtn: string;
    };
    legal: {
      eyebrow: string;
      title: string;
      tabTerms: string;
      tabRisk: string;
      tabSecurity: string;
      understood: string;
    };
    cmd: {
      placeholder: string;
      emptyPrefix: string;
      grpMarkets: string;
      grpPages: string;
      grpActions: string;
      actOnboardLabel: string;
      actOnboardHint: string;
      actConnectLabel: string;
      actConnectHint: string;
      actCopyRealmLabel: string;
      pages: Record<
        | "home"
        | "trade"
        | "markets"
        | "vault"
        | "portfolio"
        | "guide"
        | "rewards"
        | "leaderboard"
        | "docs"
        | "status"
        | "solvency",
        { label: string; hint: string }
      >;
    };
    pnlShare: {
      eyebrow: string;
      titlePrefix: string;
      hideUsd: string;
      showUsd: string;
      entryLabel: string;
      markPriceLabel: string;
      exitPriceLabel: string;
      sizeLabel: string;
      rebateLabel: string;
      oracleLabel: string;
      copySummary: string;
      copied: string;
      downloadPng: string;
    };
  };
  dapp: {
    markets: {
      activeMarkets: string;
      totalOi: string;
      cowMatched: string;
      counterSkewPairs: string;
      oppActiveTitle: string;
      oppActiveDesc: string;
      oppBalancedTitle: string;
      oppBalancedDesc: string;
      searchPlaceholder: string;
      thMarket: string;
      thMark: string;
      thTrend: string;
      thOi: string;
      thFunding: string;
      thSkewEdge: string;
      thMaxLev: string;
      thActions: string;
      specsBtn: string;
      tradeBtn: string;
      balancedText: string;
      favoritesTab: string;
    };
    portfolio: {
      connectTitle: string;
      connectDesc: string;
      connectBtn: string;
      setupBtn: string;
      totalEquity: string;
      perpMarginUpnl: string;
      lpHoldings: string;
      savingsLabel: string;
      allocTitle: string;
      curveTitle: string;
      tabPositions: string;
      tabOrders: string;
      tabLp: string;
      tabHistory: string;
      exportCsv: string;
      openTerminal: string;
      noPositions: string;
      noOrders: string;
      noTrades: string;
      manageBtn: string;
    };
    vault: {
      eyebrow: string;
      title: string;
      desc: string;
      tvlLabel: string;
      sharePriceLabel: string;
      utilizationLabel: string;
      solvencyLabel: string;
      selectTrancheTitle: string;
      depositTitlePrefix: string;
      withdrawTitlePrefix: string;
      rebalanceTitle: string;
      approveMintBtnPrefix: string;
      redeemBtnPrefix: string;
      swapGnotBtn: string;
    };
    rewards: {
      eyebrow: string;
      title: string;
      desc: string;
      viewLeaderboard: string;
      poolLabel: string;
      waiversPaidLabel: string;
      cowVolLabel: string;
      cowSavedLabel: string;
      checklistTitle: string;
      completedSuffix: string;
      quests: Array<{
        id: string;
        title: string;
        desc: string;
        ctaPending: string;
        ctaDone: string;
      }>;
      recentCowTitle: string;
      recentRebatesTitle: string;
      doneBadge: string;
      pendingBadge: string;
      connectFirst: string;
    };
    leaderboard: {
      tradersLabel: string;
      volLabel: string;
      execsLabel: string;
      poolLabel: string;
      searchPlaceholder: string;
      emptyTitle: string;
      emptyDesc: string;
      tradeNow: string;
    };
    status: {
      tabTelemetry: string;
      tabSolvency: string;
      transportLabel: string;
      latencyLabel: string;
      rpcLabel: string;
      protocolStatusLabel: string;
      runProbe: string;
      probing: string;
      solvTitle: string;
      copyProofJson: string;
      copiedJson: string;
      downloadJson: string;
      stackTitle: string;
      balanceSheetTitle: string;
      liqEventsTitle: string;
      signersTitle: string;
    };
    docs: {
      tocTitle: string;
      openTerminal: string;
      openVisualGuide: string;
      sections: {
        overview: string;
        mechanics: string;
        specs: string;
        ratio: string;
        quickstart: string;
        api: string;
      };
    };
    trade: {
      depthTab: string;
      tapeTab: string;
      oiPressure: string;
      placeLong: string;
      placeShort: string;
      connectToTrade: string;
      feeModelLabel: string;
      flatLabel: string;
      pnlShareLabel: string;
      freeOpenTag: string;
      leverageLabel: string;
      reduceOnlyLabel: string;
      tabPositions: string;
      tabOrders: string;
      tabHistory: string;
      emptyConnectTitle: string;
      emptyConnectDesc: string;
      emptyOpenTitle: string;
      emptyOpenDesc: string;
      setupGuideBtn: string;
      operational: string;
      paused: string;
      closeOnly: string;
      engineV2Cow: string;
      change24h: string;
      highLow24h: string;
      specsBtn: string;
      showDepth: string;
      hideDepth: string;
      chartIndicators: string;
      chartOverlays: string;
      quickLong: string;
      quickShort: string;
    };
  };
}
