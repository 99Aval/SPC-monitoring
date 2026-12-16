"""Keep test runs out of the real detection history."""
import os
import tempfile

os.environ["STATE_DIR"] = tempfile.mkdtemp(prefix="solarspc-test-")
