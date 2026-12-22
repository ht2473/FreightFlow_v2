//go:build !linux

package app

func freeSpaceMB(string) uint64 { return 0 }
