#!/usr/bin/env python3
"""Offline manifest tool. Stop all archive writers before running."""
import argparse, hashlib, json, os, stat, sys
from pathlib import Path

def scan(root):
    root = Path(root)
    if root.is_symlink() or not root.is_dir(): raise ValueError('Invalid archive root')
    result = {}
    def fail(error): raise error
    for base, dirs, files in os.walk(root, followlinks=False, onerror=fail):
        for name in dirs:
            if (Path(base)/name).is_symlink(): raise ValueError('Symlink directory')
        for name in files:
            p = Path(base)/name
            fd = os.open(p, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
            with os.fdopen(fd, 'rb') as f:
                before = os.fstat(f.fileno())
                if not stat.S_ISREG(before.st_mode) or before.st_nlink != 1: raise ValueError('Nonregular or linked file')
                digest = hashlib.file_digest(f, 'sha256').hexdigest()
                after = os.fstat(f.fileno())
                if (before.st_size,before.st_mtime_ns,before.st_ctime_ns) != (after.st_size,after.st_mtime_ns,after.st_ctime_ns): raise ValueError('File changed during scan')
            result[p.relative_to(root).as_posix()] = {'bytes':after.st_size,'sha256':digest}
    return result

def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('action',choices=['create','verify']);p.add_argument('archive',type=Path);p.add_argument('manifest',type=Path);a=p.parse_args()
    if a.manifest.resolve().is_relative_to(a.archive.resolve()): raise ValueError('Manifest must be outside archive')
    actual=scan(a.archive)
    if a.action=='create':
        fd=os.open(a.manifest,os.O_WRONLY|os.O_CREAT|os.O_EXCL|os.O_NOFOLLOW,0o600)
        with os.fdopen(fd,'w') as f: json.dump(actual,f,sort_keys=True,indent=2)
    else:
        fd=os.open(a.manifest,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK)
        with os.fdopen(fd,'r') as f:
            info=os.fstat(f.fileno())
            if not stat.S_ISREG(info.st_mode) or info.st_nlink != 1: raise ValueError('Invalid manifest file')
            expected=json.load(f)
        if not isinstance(expected,dict): raise ValueError('Invalid manifest structure')
        if expected!=actual:
            print('Archive mismatch: missing=%d extra=%d changed=%d' %(len(expected.keys()-actual.keys()),len(actual.keys()-expected.keys()),sum(expected[k]!=actual[k] for k in expected.keys()&actual.keys())),file=sys.stderr);return 1
    print('Files verified or inventoried:',len(actual));return 0
if __name__=='__main__': sys.exit(main())
