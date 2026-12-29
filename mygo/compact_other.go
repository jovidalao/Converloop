//go:build !darwin

package main

import "github.com/egoist/mygo"

func animateFrame(*mygo.Window, mygo.Rectangle) bool { return false }
