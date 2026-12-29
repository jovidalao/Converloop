package main

import (
	"testing"

	"github.com/egoist/mygo"
)

func TestCompactFrame(t *testing.T) {
	main := mygo.Rectangle{X: -1470, Y: 120, Width: 1180, Height: 800}
	work := mygo.Rectangle{X: -1600, Y: 32, Width: 1600, Height: 1040}
	if got := fitFrame(compactFrame(main), work); got != (mygo.Rectangle{X: -1090, Y: 220, Width: 420, Height: 600}) {
		t.Fatal(got)
	}
	if got := fitFrame(main, work); got != main {
		t.Fatal(got)
	}
	// Returning after unplugging the external display should keep the titlebar reachable.
	primary := mygo.Rectangle{Y: 24, Width: 1000, Height: 680}
	if got := fitFrame(main, primary); got != primary {
		t.Fatal(got)
	}
	if got := fitFrame(main, mygo.Rectangle{}); got != main {
		t.Fatal(got)
	}
}
