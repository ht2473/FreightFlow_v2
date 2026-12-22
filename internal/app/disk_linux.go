package app

import "syscall"

func freeSpaceMB(path string) uint64 {
	var stat syscall.Statfs_t
	if syscall.Statfs(path, &stat) != nil || stat.Bsize <= 0 {
		return 0
	}
	return stat.Bavail * uint64(stat.Bsize) / (1 << 20)
}
