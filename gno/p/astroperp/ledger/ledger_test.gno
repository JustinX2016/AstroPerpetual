package ledger

import (
	"chain"
	"math"
	"testing"
)

func TestLedgerLifecycleAndStorageCleanup(t *testing.T) {
	l := New("Astro USD", "aUSDC", 6)
	alice := chain.PackageAddress("gno.land/r/test/alice")
	bob := chain.PackageAddress("gno.land/r/test/bob")
	spender := chain.PackageAddress("gno.land/r/test/vault")

	if err := l.Mint(alice, 1000); err != nil {
		t.Fatalf("mint failed: %v", err)
	}
	if l.TotalSupply() != 1000 || l.BalanceOf(alice) != 1000 || l.BalanceCount() != 1 {
		t.Fatalf("unexpected state after mint")
	}

	if err := l.Approve(alice, spender, 600); err != nil {
		t.Fatalf("approve failed: %v", err)
	}
	if l.Allowance(alice, spender) != 600 || l.AllowanceCount() != 1 {
		t.Fatalf("unexpected allowance state")
	}

	if err := l.TransferFrom(spender, alice, bob, 600); err != nil {
		t.Fatalf("transferFrom failed: %v", err)
	}
	if l.AllowanceCount() != 0 {
		t.Fatalf("expected allowance AVL entry deleted when zero, got %d", l.AllowanceCount())
	}
	if l.BalanceOf(alice) != 400 || l.BalanceOf(bob) != 600 {
		t.Fatalf("unexpected balances after transferFrom")
	}

	if err := l.Transfer(alice, bob, 400); err != nil {
		t.Fatalf("transfer failed: %v", err)
	}
	if l.BalanceCount() != 1 || l.BalanceOf(alice) != 0 {
		t.Fatalf("expected alice balance AVL entry removed when zero, got count=%d", l.BalanceCount())
	}

	if err := l.Burn(bob, 1000); err != nil {
		t.Fatalf("burn failed: %v", err)
	}
	if l.TotalSupply() != 0 || l.BalanceCount() != 0 {
		t.Fatalf("expected empty ledger after full burn, got supply=%d count=%d", l.TotalSupply(), l.BalanceCount())
	}
}

func TestLedgerGuards(t *testing.T) {
	l := New("Astro USD", "aUSDC", 6)
	alice := chain.PackageAddress("gno.land/r/test/alice")
	bob := chain.PackageAddress("gno.land/r/test/bob")

	if err := l.Mint("", 10); err != ErrInvalidAddress {
		t.Fatalf("expected ErrInvalidAddress, got %v", err)
	}
	if err := l.Mint(alice, -1); err != ErrNegativeAmount {
		t.Fatalf("expected ErrNegativeAmount, got %v", err)
	}
	if err := l.Mint(alice, math.MaxInt64); err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if err := l.Mint(bob, 1); err != ErrOverflow {
		t.Fatalf("expected ErrOverflow, got %v", err)
	}
	if err := l.TransferFrom(bob, alice, bob, 1); err != ErrInsufficientAllowance {
		t.Fatalf("expected ErrInsufficientAllowance, got %v", err)
	}
	// L-9: failed TransferFrom due to insufficient balance must not deduct allowance.
	l2 := New("Test", "TST", 6)
	if err := l2.Approve(alice, bob, 100); err != nil {
		t.Fatalf("approve failed: %v", err)
	}
	if err := l2.TransferFrom(bob, alice, bob, 50); err != ErrInsufficientBalance {
		t.Fatalf("expected ErrInsufficientBalance, got %v", err)
	}
	if got := l2.Allowance(alice, bob); got != 100 {
		t.Fatalf("expected allowance unchanged at 100 after failed TransferFrom, got %d", got)
	}
}
