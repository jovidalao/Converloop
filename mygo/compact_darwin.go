package main

import (
	"github.com/ebitengine/purego"
	"github.com/ebitengine/purego/objc"
	"github.com/egoist/mygo"
)

// MyGo SetBounds uses setFrame:display: without the AppKit animation flag.
// Match its top-left to bottom-left conversion, and move and resize together.
func animateFrame(w *mygo.Window, target mygo.Rectangle) bool {
	height := mygo.Screen.PrimaryDisplay().Bounds.Height
	handle := w.NativeHandle()
	addr, err := purego.Dlsym(purego.RTLD_DEFAULT, "objc_msgSend")
	if err != nil || height <= 0 || handle == 0 {
		return false
	}
	type rect struct{ X, Y, Width, Height float64 }
	var setFrame func(uintptr, objc.SEL, rect, bool, bool)
	purego.RegisterFunc(&setFrame, addr)
	frame := rect{float64(target.X), float64(height - target.Y - target.Height), float64(target.Width), float64(target.Height)}
	setFrame(handle, objc.RegisterName("setFrame:display:animate:"), frame, true, true)
	return true
}
