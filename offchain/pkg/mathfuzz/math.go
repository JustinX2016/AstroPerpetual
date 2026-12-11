// Package mathfuzz mirrors AstroPerp's on-chain Gno fixed-point math (fp & math)
// in pure Go for cross-verification and Go fuzz testing against math/big.Int.
package mathfuzz

import "math/bits"

const (
	PriceScale uint64 = 100_000_000
	UsdScale   uint64 = 100_000_000
	TokenScale uint64 = 1_000_000
	AccScale   uint64 = 1_000_000_000_000_000_000
	BpsScale   uint64 = 10_000
	SecPerYear uint64 = 31_536_000
)

type U128 struct {
	Hi uint64
	Lo uint64
}

func (x U128) IsZero() bool { return x.Hi == 0 && x.Lo == 0 }

func (x U128) Cmp(y U128) int {
	if x.Hi < y.Hi {
		return -1
	}
	if x.Hi > y.Hi {
		return 1
	}
	if x.Lo < y.Lo {
		return -1
	}
	if x.Lo > y.Lo {
		return 1
	}
	return 0
}

func (x U128) Add(y U128) (U128, bool) {
	lo, c := bits.Add64(x.Lo, y.Lo, 0)
	hi, c := bits.Add64(x.Hi, y.Hi, c)
	return U128{Hi: hi, Lo: lo}, c != 0
}

func (x U128) Sub(y U128) (U128, bool) {
	lo, b := bits.Sub64(x.Lo, y.Lo, 0)
	hi, b := bits.Sub64(x.Hi, y.Hi, b)
	return U128{Hi: hi, Lo: lo}, b != 0
}

type I128 struct {
	Neg bool
	Mag U128
}

func I128FromU128(mag U128, neg bool) I128 {
	if mag.IsZero() {
		return I128{}
	}
	return I128{Neg: neg, Mag: mag}
}

func (x I128) IsZero() bool { return x.Mag.IsZero() }
func (x I128) IsPos() bool  { return !x.IsZero() && !x.Neg }
func (x I128) IsNeg() bool  { return !x.IsZero() && x.Neg }

func mulU128x64(x U128, m uint64) (w2, w1, w0 uint64) {
	p0Hi, lo := bits.Mul64(x.Lo, m)
	p1Hi, p1Lo := bits.Mul64(x.Hi, m)
	mid, c := bits.Add64(p1Lo, p0Hi, 0)
	top, _ := bits.Add64(p1Hi, 0, c)
	return top, mid, lo
}

func div192x64(w2, w1, w0, d uint64) (U128, uint64, bool) {
	if d == 0 || w2 >= d {
		return U128{}, 0, false
	}
	qHi, r1 := bits.Div64(w2, w1, d)
	qLo, r0 := bits.Div64(r1, w0, d)
	return U128{Hi: qHi, Lo: qLo}, r0, true
}

func MulDivU128x64Floor(x U128, mul, div uint64) (U128, bool) {
	if div == 0 {
		return U128{}, false
	}
	if x.IsZero() || mul == 0 {
		return U128{}, true
	}
	w2, w1, w0 := mulU128x64(x, mul)
	q, _, ok := div192x64(w2, w1, w0, div)
	return q, ok
}

func MulDivU128x64Ceil(x U128, mul, div uint64) (U128, bool) {
	if div == 0 {
		return U128{}, false
	}
	if x.IsZero() || mul == 0 {
		return U128{}, true
	}
	w2, w1, w0 := mulU128x64(x, mul)
	q, rem, ok := div192x64(w2, w1, w0, div)
	if !ok {
		return U128{}, false
	}
	if rem > 0 {
		sum, ov := q.Add(U128{Lo: 1})
		if ov {
			return U128{}, false
		}
		q = sum
	}
	return q, true
}

func MulDivI128x64FavorPool(x I128, mul, div uint64) (I128, bool) {
	if div == 0 {
		return I128{}, false
	}
	if x.IsZero() || mul == 0 {
		return I128{}, true
	}
	if x.IsPos() {
		q, ok := MulDivU128x64Ceil(x.Mag, mul, div)
		if !ok {
			return I128{}, false
		}
		return I128FromU128(q, false), true
	}
	q, ok := MulDivU128x64Floor(x.Mag, mul, div)
	if !ok {
		return I128{}, false
	}
	return I128FromU128(q, true), true
}

func PositionPnLUSD(isLong bool, sizeUSD, sizeBase, markPrice uint64) (I128, bool) {
	if sizeBase == 0 || sizeUSD == 0 {
		return I128{}, true
	}
	if markPrice == 0 {
		return I128{}, false
	}
	entry := U128{Lo: sizeUSD}
	if isLong {
		valFloor, ok := MulDivU128x64Floor(U128{Lo: sizeBase}, markPrice, PriceScale)
		if !ok {
			return I128{}, false
		}
		if valFloor.Cmp(entry) >= 0 {
			d, _ := valFloor.Sub(entry)
			return I128FromU128(d, false), true
		}
		d, _ := entry.Sub(valFloor)
		return I128FromU128(d, true), true
	}
	valCeil, ok := MulDivU128x64Ceil(U128{Lo: sizeBase}, markPrice, PriceScale)
	if !ok {
		return I128{}, false
	}
	if entry.Cmp(valCeil) >= 0 {
		d, _ := entry.Sub(valCeil)
		return I128FromU128(d, false), true
	}
	d, _ := valCeil.Sub(entry)
	return I128FromU128(d, true), true
}

func CalcMintShares(netDepositAusdc, poolEquityAusdc, totalShares uint64) (uint64, bool) {
	if netDepositAusdc == 0 {
		return 0, false
	}
	if totalShares == 0 {
		return netDepositAusdc, true
	}
	if poolEquityAusdc == 0 {
		return 0, false
	}
	q, ok := MulDivU128x64Floor(U128{Lo: netDepositAusdc}, totalShares, poolEquityAusdc)
	if !ok || q.Hi != 0 {
		return 0, false
	}
	return q.Lo, true
}
