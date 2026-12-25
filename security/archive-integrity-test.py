import unittest,tempfile,subprocess,sys
from pathlib import Path
SCRIPT=Path(__file__).with_name('archive-integrity.py')
class Integrity(unittest.TestCase):
 def setUp(self):
  self.tmp=tempfile.TemporaryDirectory();self.addCleanup(self.tmp.cleanup);self.root=Path(self.tmp.name)/'archive';self.root.mkdir();self.manifest=self.root.parent/'manifest';(self.root/'a').write_text('hello')
 def run_tool(self,action): return subprocess.run([sys.executable,str(SCRIPT),action,str(self.root),str(self.manifest)],capture_output=True).returncode
 def test_roundtrip(self): self.assertEqual(self.run_tool('create'),0);self.assertEqual(self.run_tool('verify'),0)
 def test_changed(self): self.assertEqual(self.run_tool('create'),0);(self.root/'a').write_text('world');self.assertNotEqual(self.run_tool('verify'),0)
 def test_added(self): self.assertEqual(self.run_tool('create'),0);(self.root/'b').touch();self.assertNotEqual(self.run_tool('verify'),0)
 def test_missing(self): self.assertEqual(self.run_tool('create'),0);(self.root/'a').unlink();self.assertNotEqual(self.run_tool('verify'),0)
 def test_symlink(self): (self.root/'b').symlink_to('/etc/passwd');self.assertNotEqual(self.run_tool('create'),0)
 def test_no_overwrite(self): self.assertEqual(self.run_tool('create'),0);self.assertNotEqual(self.run_tool('create'),0)
 def test_hardlink(self):
  import os
  os.link(self.root/'a',self.root/'b');self.assertNotEqual(self.run_tool('create'),0)
 def test_fifo(self):
  import os
  os.mkfifo(self.root/'pipe');self.assertNotEqual(self.run_tool('create'),0)
 def test_manifest_symlink(self):
  self.assertEqual(self.run_tool('create'),0);other=self.manifest.with_name('other');self.manifest.rename(other);self.manifest.symlink_to(other);self.assertNotEqual(self.run_tool('verify'),0)
 def test_manifest_invalid(self):
  self.manifest.write_text('[]');self.assertNotEqual(self.run_tool('verify'),0)
if __name__=='__main__': unittest.main()
