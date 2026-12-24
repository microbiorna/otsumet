"""Entry script for PyInstaller, which cannot use a file called ``__main__.py``."""

from engine.__main__ import main

if __name__ == "__main__":
    main()
