package main

import (
	"runtime"

	"github.com/egoist/mygo"
)

// Use the work area, including negative screen origins and a relocated Dock.
// A display may have been removed while the compact window was open.
func fitFrame(frame, work mygo.Rectangle) mygo.Rectangle {
	if work.Width <= 0 || work.Height <= 0 {
		return frame
	}
	frame.Width = min(frame.Width, work.Width)
	frame.Height = min(frame.Height, work.Height)
	frame.X = max(work.X, min(frame.X, work.X+work.Width-frame.Width))
	frame.Y = max(work.Y, min(frame.Y, work.Y+work.Height-frame.Height))
	return frame
}

func compactFrame(frame mygo.Rectangle) mygo.Rectangle {
	return mygo.Rectangle{
		X: frame.X + (frame.Width-420)/2, Y: frame.Y + (frame.Height-600)/2,
		Width: 420, Height: 600,
	}
}

// Serialize the minimum size, geometry and restoration state on the UI thread.
// Repeated requests for the same mode must not replace the saved main frame.
func (d *Desktop) setCompact(compact, animate bool) bool {
	var actual bool
	mygo.RunOnMain(func() {
		defer func() { actual = d.mainFrame != nil }()
		w := d.window
		if compact == (d.mainFrame != nil) || w.IsFullScreen() {
			return
		}
		var target mygo.Rectangle
		if compact {
			frame := w.Bounds()
			if runtime.GOOS == "windows" && w.IsMaximized() {
				d.restoreMaximized = true
				w.Unmaximize()
				frame = w.Bounds()
			}
			d.mainFrame = &frame
			target = compactFrame(frame)
			w.SetMinimumSize(360, 480)
		} else {
			target = *d.mainFrame
			d.mainFrame = nil
			if runtime.GOOS == "windows" && w.IsMaximized() {
				w.Unmaximize()
			}
		}
		target = fitFrame(target, mygo.Screen.DisplayMatching(target).WorkArea)
		if !animate || !animateFrame(w, target) {
			w.SetBounds(target)
		}
		if !compact {
			w.SetMinimumSize(720, 520)
			if d.restoreMaximized {
				w.Maximize()
				d.restoreMaximized = false
			}
		}
	})
	return actual
}
