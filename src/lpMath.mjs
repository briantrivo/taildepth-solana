export function computeV2ImpermanentLoss(priceRatio) {
  const r = Number(priceRatio);
  if (!Number.isFinite(r) || r <= 0) {
    throw new Error("Price ratio must be a positive number");
  }
  return (2 * Math.sqrt(r)) / (1 + r) - 1;
}

export function computeClmmImpermanentLoss({
  entryPrice,
  currentPrice,
  lowerPrice,
  upperPrice,
  depositUsd = 1000
}) {
  const p0 = Number(entryPrice);
  const p = Number(currentPrice);
  const pa = Number(lowerPrice);
  const pb = Number(upperPrice);
  const v0 = Number(depositUsd);

  if (!(p0 > 0 && p > 0 && pa > 0 && pb > pa && v0 > 0)) {
    throw new Error("Invalid CLMM price bounds or deposit amount");
  }
  if (p0 < pa || p0 > pb) {
    throw new Error("Entry price must lie inside [lowerPrice, upperPrice]");
  }

  const sp0 = Math.sqrt(p0);
  const spa = Math.sqrt(pa);
  const spb = Math.sqrt(pb);
  const sp = Math.sqrt(p);

  const denom = 2 * sp0 - p0 / spb - spa;
  const liquidity = denom > 0 ? v0 / denom : 0;

  // Initial token inventory at entry
  const x0 = liquidity * (1 / sp0 - 1 / spb);
  const y0 = liquidity * (sp0 - spa);
  const hodlValueUsd = x0 * p + y0;

  // Inventory at current price P
  let x = 0;
  let y = 0;
  let inRange = false;
  if (p <= pa) {
    x = liquidity * (1 / spa - 1 / spb);
    y = 0;
  } else if (p >= pb) {
    x = 0;
    y = liquidity * (spb - spa);
  } else {
    x = liquidity * (1 / sp - 1 / spb);
    y = liquidity * (sp - spa);
    inRange = true;
  }

  const lpValueUsd = x * p + y;
  const ilUsd = lpValueUsd - hodlValueUsd;
  const ilPctOfHodl = hodlValueUsd > 0 ? (ilUsd / hodlValueUsd) * 100 : 0;
  const ilPctOfInitial = (ilUsd / v0) * 100;
  const baseValue = x * p;
  const baseSharePct = lpValueUsd > 0 ? (baseValue / lpValueUsd) * 100 : 0;
  const quoteSharePct = lpValueUsd > 0 ? (y / lpValueUsd) * 100 : 0;

  const widthFactor = 1 - Math.sqrt(Math.sqrt(pa / pb));
  const capitalEfficiencyMultiplier = widthFactor > 0.01 ? Math.min(25, 1 / widthFactor) : 25;

  return {
    lpValueUsd: Number(lpValueUsd.toFixed(2)),
    hodlValueUsd: Number(hodlValueUsd.toFixed(2)),
    ilUsd: Number(ilUsd.toFixed(2)),
    ilPctOfHodl: Number(ilPctOfHodl.toFixed(3)),
    ilPctOfInitial: Number(ilPctOfInitial.toFixed(3)),
    inRange,
    baseSharePct: Number(baseSharePct.toFixed(1)),
    quoteSharePct: Number(quoteSharePct.toFixed(1)),
    capitalEfficiencyMultiplier: Number(capitalEfficiencyMultiplier.toFixed(2))
  };
}

export function backtestLpOnOhlcv({
  candles,
  depositUsd = 1000,
  lowerPct = -0.2,
  upperPct = 0.25,
  feeTierBps = 25,
  poolReserveUsd = 500_000
}) {
  if (!Array.isArray(candles) || candles.length < 2) {
    throw new Error("At least 2 OHLCV daily candles are required for LP backtest");
  }
  const safeDeposit = Math.max(10, Number(depositUsd) || 1000);
  const safeFeeBps = Math.max(1, Number(feeTierBps) || 25);
  const safeReserve = Math.max(1000, Number(poolReserveUsd) || 500_000);

  const entryPrice = candles[0].open || candles[0].close;
  const lowerPrice = entryPrice * (1 + lowerPct);
  const upperPrice = entryPrice * (1 + upperPct);
  if (!(lowerPrice > 0 && upperPrice > lowerPrice && entryPrice >= lowerPrice && entryPrice <= upperPrice)) {
    throw new Error("Range bounds must bracket initial entry price cleanly");
  }

  const poolShare = safeDeposit / (safeReserve + safeDeposit);
  let cumulativeFeesUsd = 0;
  let inRangeDays = 0;
  let outOfRangeDays = 0;

  const dailySeries = candles.map((c) => {
    let inRangeFraction = 0;
    if (c.high >= lowerPrice && c.low <= upperPrice) {
      if (c.high === c.low) {
        inRangeFraction = 1;
      } else {
        const overlap = Math.min(c.high, upperPrice) - Math.max(c.low, lowerPrice);
        inRangeFraction = Math.max(0, Math.min(1, overlap / (c.high - c.low)));
      }
    }

    if (inRangeFraction > 0) inRangeDays++;
    else outOfRangeDays++;

    const dailyPoolFee = c.volumeUsd * (safeFeeBps / 10_000);
    const dayFeeUsd = dailyPoolFee * poolShare * inRangeFraction;
    cumulativeFeesUsd += dayFeeUsd;

    const clmmSnap = computeClmmImpermanentLoss({
      entryPrice,
      currentPrice: c.close,
      lowerPrice,
      upperPrice,
      depositUsd: safeDeposit
    });

    const v2Ratio = c.close / entryPrice;
    const v2IlRatio = computeV2ImpermanentLoss(v2Ratio);
    const hodlEq = safeDeposit * (0.5 + 0.5 * v2Ratio);
    const v2ValueUsd = hodlEq * (1 + v2IlRatio);

    return {
      dateIso: c.dateIso,
      close: c.close,
      high: c.high,
      low: c.low,
      volumeUsd: c.volumeUsd,
      inRangeFraction: Number(inRangeFraction.toFixed(3)),
      dayFeeUsd: Number(dayFeeUsd.toFixed(2)),
      cumulativeFeesUsd: Number(cumulativeFeesUsd.toFixed(2)),
      clmmLpPlusFeesUsd: Number((clmmSnap.lpValueUsd + cumulativeFeesUsd).toFixed(2)),
      hodlValueUsd: clmmSnap.hodlValueUsd,
      v2LpPlusFeesUsd: Number((v2ValueUsd + cumulativeFeesUsd).toFixed(2))
    };
  });

  const lastCandle = candles[candles.length - 1];
  const finalClmm = computeClmmImpermanentLoss({
    entryPrice,
    currentPrice: lastCandle.close,
    lowerPrice,
    upperPrice,
    depositUsd: safeDeposit
  });

  const finalV2Ratio = lastCandle.close / entryPrice;
  const finalV2IlPct = computeV2ImpermanentLoss(finalV2Ratio) * 100;
  const totalDays = candles.length;
  const timeInRangePct = (inRangeDays / totalDays) * 100;
  const feeAprPct = (cumulativeFeesUsd / safeDeposit) * (365 / totalDays) * 100;
  const clmmFinalValueUsd = finalClmm.lpValueUsd + cumulativeFeesUsd;
  const netPnlVsHoldUsd = clmmFinalValueUsd - finalClmm.hodlValueUsd;
  const netRoiPct = ((clmmFinalValueUsd - safeDeposit) / safeDeposit) * 100;

  return {
    daysEvaluated: totalDays,
    entryPrice,
    finalPrice: lastCandle.close,
    priceReturnPct: Number((((lastCandle.close - entryPrice) / entryPrice) * 100).toFixed(2)),
    lowerPrice,
    upperPrice,
    lowerPct,
    upperPct,
    feeTierBps: safeFeeBps,
    depositUsd: safeDeposit,
    inRangeDays,
    outOfRangeDays,
    timeInRangePct: Number(timeInRangePct.toFixed(1)),
    totalFeesUsd: Number(cumulativeFeesUsd.toFixed(2)),
    feeAprPct: Number(feeAprPct.toFixed(2)),
    clmmPosition: finalClmm,
    clmmFinalValueUsd: Number(clmmFinalValueUsd.toFixed(2)),
    v2IlPct: Number(finalV2IlPct.toFixed(3)),
    netPnlVsHoldUsd: Number(netPnlVsHoldUsd.toFixed(2)),
    netRoiPct: Number(netRoiPct.toFixed(2)),
    dailySeries
  };
}

export function computeExecutionSlippageCurve({
  reserveUsd,
  feeTierBps = 25,
  tradeSizesUsd = [250, 1000, 2500, 5000, 10000, 25000]
}) {
  const safeReserve = Math.max(1, Number(reserveUsd) || 1);
  const oneSideReserve = safeReserve / 2;
  const feePct = (Number(feeTierBps) || 0) / 100;

  return tradeSizesUsd.map((size) => {
    const impactPct = (size / (oneSideReserve + size)) * 100;
    const totalCostPct = impactPct + feePct;
    return {
      tradeSizeUsd: size,
      priceImpactPct: Number(impactPct.toFixed(4)),
      feePct: Number(feePct.toFixed(3)),
      totalExecutionCostPct: Number(totalCostPct.toFixed(4)),
      executionCostUsd: Number(((size * totalCostPct) / 100).toFixed(2)),
      tier: impactPct < 0.5 ? "INSTITUTIONAL" : impactPct < 2.0 ? "MODERATE" : "THIN_BOOK"
    };
  });
}

export function buildStressScenarios({
  entryPrice,
  lowerPrice,
  upperPrice,
  depositUsd = 1000,
  estimatedFeesUsd = 0
}) {
  const shocks = [-0.5, -0.3, -0.15, 0, 0.25, 0.5, 1.0];
  return shocks.map((shock) => {
    const targetPrice = entryPrice * (1 + shock);
    const snap = computeClmmImpermanentLoss({
      entryPrice,
      currentPrice: targetPrice,
      lowerPrice,
      upperPrice,
      depositUsd
    });
    return {
      shockPct: Math.round(shock * 100),
      targetPrice,
      inRange: snap.inRange,
      clmmLpPlusFeesUsd: Number((snap.lpValueUsd + estimatedFeesUsd).toFixed(2)),
      hodlValueUsd: snap.hodlValueUsd,
      ilPctOfHodl: snap.ilPctOfHodl
    };
  });
}
