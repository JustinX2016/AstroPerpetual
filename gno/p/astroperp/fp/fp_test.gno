package fp

import (
	"math"
	"testing"

	"gno.land/p/astrooracle/types_v2"
)

func TestMulDiv64FloorAndCeil(t *testing.T) {
	max := ^uint64(0)
	q, ok := MulDiv64Floor(max, 5, 5)
	if !ok || q != max {
		t.Fatalf("expected max=%d, got %d ok=%v", max, q, ok)
	}
	qc, ok := MulDiv64Ceil(10, 1, 3)
	if !ok || qc != 4 {
		t.Fatalf("expected ceil=4, got %d ok=%v", qc, ok)
	}
	qf, ok := MulDiv64Floor(10, 1, 3)
	if !ok || qf != 3 {
		t.Fatalf("expected floor=3, got %d ok=%v", qf, ok)
	}
	if _, ok := MulDiv64Floor(max, 2, 1); ok {
		t.Fatalf("expected overflow on max*2/1")
	}
	if _, ok := MulDiv64Ceil(max, 1, 1); !ok {
		t.Fatalf("expected exact max*1/1 without remainder to succeed")
	}
	if _, ok := MulDiv64Ceil(max, 3, 2); ok {
		t.Fatalf("expected overflow on max*3/2")
	}
	if _, ok := MulDiv64Floor(1, 1, 0); ok {
		t.Fatalf("expected div-by-zero false")
	}
}

func TestMulDivU128x64Exact192Bit(t *testing.T) {
	// (2^64 + 3) * 10 / 4 = (2^64 * 10 + 30) / 4 = 2^62 * 10 + 7.5
	x := types_v2.U128{Hi: 1, Lo: 3}
	qFloor, ok := MulDivU128x64Floor(x, 10, 4)
	if !ok || qFloor.Hi != 2 || qFloor.Lo != (uint64(1)<<63)+7 {
		t.Fatalf("unexpected floor: hi=%d lo=%d ok=%v", qFloor.Hi, qFloor.Lo, ok)
	}
	qCeil, ok := MulDivU128x64Ceil(x, 10, 4)
	if !ok || qCeil.Hi != 2 || qCeil.Lo != (uint64(1)<<63)+8 {
		t.Fatalf("unexpected ceil: hi=%d lo=%d ok=%v", qCeil.Hi, qCeil.Lo, ok)
	}

	// Overflow 128-bit when x.Hi * mul / div >= 2^64
	if _, ok := MulDivU128x64Floor(types_v2.U128{Hi: ^uint64(0), Lo: 0}, 2, 1); ok {
		t.Fatalf("expected 128-bit overflow")
	}
}

func TestMulDivI128x64FavorPoolAndMinInt64(t *testing.T) {
	pos := types_v2.I128FromInt64(10)
	neg := types_v2.I128FromInt64(-10)

	// 10 / 3 = 3.33 -> +4 for positive, -3 for negative (favors pool)
	qp, ok := MulDivI128x64FavorPool(pos, 1, 3)
	if !ok || qp.Neg || qp.Mag.Lo != 4 {
		t.Fatalf("expected +4, got %s ok=%v", qp.String(), ok)
	}
	qn, ok := MulDivI128x64FavorPool(neg, 1, 3)
	if !ok || !qn.Neg || qn.Mag.Lo != 3 {
		t.Fatalf("expected -3, got %s ok=%v", qn.String(), ok)
	}

	// Exact division has no rounding discrepancy
	qt, ok := MulDivI128x64TowardZero(neg, 3, 2)
	if !ok || !qt.Neg || qt.Mag.Lo != 15 {
		t.Fatalf("expected -15, got %s ok=%v", qt.String(), ok)
	}

	minI := types_v2.I128FromInt64(math.MinInt64)
	qMin, ok := MulDivI128x64FavorPool(minI, 1, 2)
	if !ok || !qMin.Neg || qMin.Mag.Lo != (uint64(1)<<62) {
		t.Fatalf("unexpected MinInt64/2: %s ok=%v", qMin.String(), ok)
	}
}

func TestScaleAndClamp(t *testing.T) {
	usd, ok := Tokens6ToUsd8(1_234_567)
	if !ok || usd != 123_456_700 {
		t.Fatalf("unexpected Tokens6ToUsd8: %d ok=%v", usd, ok)
	}
	if Usd8ToTokens6Floor(123_456_799) != 1_234_567 {
		t.Fatalf("unexpected Usd8ToTokens6Floor")
	}
	ceilTok, ok := Usd8ToTokens6Ceil(123_456_701)
	if !ok || ceilTok != 1_234_568 {
		t.Fatalf("unexpected Usd8ToTokens6Ceil: %d ok=%v", ceilTok, ok)
	}
	if _, ok := Tokens6ToUsd8(^uint64(0)); ok {
		t.Fatalf("expected overflow on MaxUint64 * 100")
	}

	clamped := ClampI128(types_v2.I128FromInt64(50), types_v2.I128FromInt64(-10), types_v2.I128FromInt64(20))
	if clamped.Cmp(types_v2.I128FromInt64(20)) != 0 {
		t.Fatalf("expected 20, got %s", clamped.String())
	}
}
