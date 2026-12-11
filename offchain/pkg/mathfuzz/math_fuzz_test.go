package mathfuzz

import (
	"math/big"
	"testing"
)

func u128ToBig(x U128) *big.Int {
	v := new(big.Int).SetUint64(x.Hi)
	v.Lsh(v, 64)
	v.Or(v, new(big.Int).SetUint64(x.Lo))
	return v
}

func i128ToBig(x I128) *big.Int {
	v := u128ToBig(x.Mag)
	if x.IsNeg() {
		v.Neg(v)
	}
	return v
}

var maxU128Big = new(big.Int).Sub(new(big.Int).Lsh(big.NewInt(1), 128), big.NewInt(1))

func FuzzMulDivU128x64(f *testing.F) {
	f.Add(uint64(1), uint64(3), uint64(10), uint64(4))
	f.Add(^uint64(0), ^uint64(0), uint64(1), uint64(1))
	f.Add(uint64(0), uint64(100_000_000), uint64(50_000_000_000), uint64(100_000_000))

	f.Fuzz(func(t *testing.T, hi, lo, mul, div uint64) {
		x := U128{Hi: hi, Lo: lo}
		qf, okf := MulDivU128x64Floor(x, mul, div)
		qc, okc := MulDivU128x64Ceil(x, mul, div)

		if div == 0 {
			if okf || okc {
				t.Fatalf("expected div-by-zero false")
			}
			return
		}
		num := new(big.Int).Mul(u128ToBig(x), new(big.Int).SetUint64(mul))
		d := new(big.Int).SetUint64(div)
		quo, rem := new(big.Int).QuoRem(num, d, new(big.Int))

		if quo.Cmp(maxU128Big) > 0 {
			if okf {
				t.Fatalf("expected floor overflow")
			}
		} else {
			if !okf || u128ToBig(qf).Cmp(quo) != 0 {
				t.Fatalf("floor mismatch: got=%v want=%v ok=%v", u128ToBig(qf), quo, okf)
			}
		}

		ceilBig := new(big.Int).Set(quo)
		if rem.Sign() > 0 {
			ceilBig.Add(ceilBig, big.NewInt(1))
		}
		if ceilBig.Cmp(maxU128Big) > 0 {
			if okc {
				t.Fatalf("expected ceil overflow")
			}
		} else {
			if !okc || u128ToBig(qc).Cmp(ceilBig) != 0 {
				t.Fatalf("ceil mismatch: got=%v want=%v ok=%v", u128ToBig(qc), ceilBig, okc)
			}
		}
	})
}

func FuzzMulDivI128x64FavorPool(f *testing.F) {
	f.Add(false, uint64(0), uint64(10), uint64(1), uint64(3))
	f.Add(true, uint64(0), uint64(10), uint64(1), uint64(3))

	f.Fuzz(func(t *testing.T, neg bool, hi, lo, mul, div uint64) {
		x := I128FromU128(U128{Hi: hi, Lo: lo}, neg)
		q, ok := MulDivI128x64FavorPool(x, mul, div)
		if div == 0 {
			if ok {
				t.Fatalf("expected div-by-zero false")
			}
			return
		}
		num := new(big.Int).Mul(i128ToBig(x), new(big.Int).SetUint64(mul))
		d := new(big.Int).SetUint64(div)
		quo, rem := new(big.Int).QuoRem(num, d, new(big.Int))
		if num.Sign() > 0 && rem.Sign() != 0 {
			quo.Add(quo, big.NewInt(1))
		}
		if quo.Sign() < 0 {
			abs := new(big.Int).Abs(quo)
			if abs.Cmp(maxU128Big) > 0 {
				if ok {
					t.Fatalf("expected overflow")
				}
				return
			}
		} else if quo.Cmp(maxU128Big) > 0 {
			if ok {
				t.Fatalf("expected overflow")
			}
			return
		}
		if !ok || i128ToBig(q).Cmp(quo) != 0 {
			t.Fatalf("favor-pool mismatch: got=%v want=%v ok=%v", i128ToBig(q), quo, ok)
		}
	})
}

func FuzzPositionPnL(f *testing.F) {
	f.Add(true, uint64(10_000_00000000), uint64(20_000_000), uint64(52_500_00000000))
	f.Add(false, uint64(10_000_00000000), uint64(20_000_000), uint64(48_000_00000000))

	f.Fuzz(func(t *testing.T, isLong bool, sizeUSD, sizeBase, markPrice uint64) {
		got, ok := PositionPnLUSD(isLong, sizeUSD, sizeBase, markPrice)
		if sizeBase == 0 || sizeUSD == 0 {
			if !ok || !got.IsZero() {
				t.Fatalf("expected zero PnL")
			}
			return
		}
		if markPrice == 0 {
			if ok {
				t.Fatalf("expected false on zero mark price")
			}
			return
		}
		num := new(big.Int).Mul(new(big.Int).SetUint64(sizeBase), new(big.Int).SetUint64(markPrice))
		ps := new(big.Int).SetUint64(PriceScale)
		valFloor, rem := new(big.Int).QuoRem(num, ps, new(big.Int))
		entry := new(big.Int).SetUint64(sizeUSD)
		var want *big.Int
		if isLong {
			want = new(big.Int).Sub(valFloor, entry)
		} else {
			valCeil := new(big.Int).Set(valFloor)
			if rem.Sign() > 0 {
				valCeil.Add(valCeil, big.NewInt(1))
			}
			want = new(big.Int).Sub(entry, valCeil)
		}
		if new(big.Int).Abs(want).Cmp(maxU128Big) > 0 {
			return
		}
		if !ok || i128ToBig(got).Cmp(want) != 0 {
			t.Fatalf("PnL mismatch: got=%v want=%v ok=%v", i128ToBig(got), want, ok)
		}
	})
}

func FuzzALPShares(f *testing.F) {
	f.Add(uint64(10_000_000_000), uint64(100_000_000_000), uint64(100_000_000_000))
	f.Fuzz(func(t *testing.T, deposit, equity, supply uint64) {
		shares, ok := CalcMintShares(deposit, equity, supply)
		if deposit == 0 || (supply > 0 && equity == 0) {
			if ok {
				t.Fatalf("expected false")
			}
			return
		}
		if supply == 0 {
			if !ok || shares != deposit {
				t.Fatalf("expected 1:1 mint")
			}
			return
		}
		want := new(big.Int).Mul(new(big.Int).SetUint64(deposit), new(big.Int).SetUint64(supply))
		want.Quo(want, new(big.Int).SetUint64(equity))
		if !want.IsUint64() {
			if ok {
				t.Fatalf("expected overflow")
			}
			return
		}
		if !ok || shares != want.Uint64() {
			t.Fatalf("share mismatch: got=%d want=%d ok=%v", shares, want.Uint64(), ok)
		}
	})
}
