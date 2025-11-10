# BAKS v2 — Advanced Hybrid Compression System

**BAKS v2** is an advanced hybrid compression system combining lossless and perceptual compression techniques, optimized for extreme compression ratios.

## 🚀 Quick Install

### Windows - One Command Install

```cmd
install_baks.bat
```

Or with custom GitHub repository:

```cmd
install_baks.bat https://github.com/username/baks-v2.git
```

The installer will:
1. Download the project from GitHub
2. Build the project (npm install && npm run build)
3. Create desktop shortcut
4. Register .baks file type

## Requirements

- **Python 3.7+** - https://www.python.org/
- **Node.js** - https://nodejs.org/
- **Git** (optional, but recommended)

## Building EXE Files

To convert Python files to EXE:

```cmd
build_exe.bat
```

This will create:
- `baks_installer.exe` - Installer GUI
- `baks_gui.exe` - Main GUI application
- `baks_open_silent.exe` - Silent file opener
- `register_baks_file_type.exe` - File type registration

## Usage

### CLI

```bash
# Compress
node dist/cli/index.js compress -i ./folder -o output.baks

# Decompress
node dist/cli/index.js decompress -i file.baks -o ./output_folder
```

### GUI

Double-click `baks_gui.exe` or use the desktop shortcut.

## Architecture

BAKS v2 pipeline consists of:

1. **Asset Analysis**: Identifies file types and recommends compression strategies
2. **Preprocessing**: Transformation, conversion, deduplication
3. **Tokenization**: Adaptive dictionary building (BPE-like)
4. **Entropic Encoding**: ANS/Range coding with context modeling
5. **Final Encoding**: BAKS2 format with manifest and checksums

## License

MIT
