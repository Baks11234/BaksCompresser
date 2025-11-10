import express from 'express';
import multer from 'multer';
import { join, normalize } from 'path';
import { logger } from '../utils/logger.js';

// Configure multer for file uploads
const storage = multer.memoryStorage();
const upload = multer({ 
  storage,
  limits: { fileSize: 1024 * 1024 * 1024 }, // 1GB limit
});

const app = express();

app.use(express.json());
app.use(express.static(join(process.cwd(), 'src/web-ui/public')));

// Serve HTML
app.get('/', (req, res) => {
  res.send(`
<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>BAKS v2 - Web UI</title>
    <style>
        * { margin: 0; padding: 0; box-sizing: border-box; }
        body {
            font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
            background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
            min-height: 100vh;
            padding: 20px;
        }
        .container {
            max-width: 1200px;
            margin: 0 auto;
            background: white;
            border-radius: 12px;
            box-shadow: 0 20px 60px rgba(0,0,0,0.3);
            padding: 40px;
        }
        h1 { color: #333; margin-bottom: 10px; }
        .subtitle { color: #666; margin-bottom: 30px; }
        .tabs {
            display: flex;
            gap: 10px;
            margin-bottom: 30px;
            border-bottom: 2px solid #eee;
        }
        .tab {
            padding: 12px 24px;
            cursor: pointer;
            border: none;
            background: none;
            font-size: 16px;
            color: #666;
            transition: all 0.3s;
        }
        .tab.active {
            color: #667eea;
            border-bottom: 2px solid #667eea;
        }
        .tab-content { display: none; }
        .tab-content.active { display: block; }
        .upload-area {
            border: 2px dashed #ddd;
            border-radius: 8px;
            padding: 40px;
            text-align: center;
            margin-bottom: 20px;
            transition: all 0.3s;
        }
        .upload-area.dragover {
            border-color: #667eea;
            background: #f0f4ff;
        }
        .btn {
            background: #667eea;
            color: white;
            border: none;
            padding: 12px 24px;
            border-radius: 6px;
            cursor: pointer;
            font-size: 16px;
            transition: all 0.3s;
        }
        .btn:hover { background: #5568d3; }
        .btn:disabled { background: #ccc; cursor: not-allowed; }
        .form-group {
            margin-bottom: 20px;
        }
        label {
            display: block;
            margin-bottom: 8px;
            color: #333;
            font-weight: 500;
        }
        select, input {
            width: 100%;
            padding: 10px;
            border: 1px solid #ddd;
            border-radius: 6px;
            font-size: 14px;
        }
        .progress {
            width: 100%;
            height: 20px;
            background: #eee;
            border-radius: 10px;
            overflow: hidden;
            margin: 20px 0;
            display: none;
        }
        .progress-bar {
            height: 100%;
            background: #667eea;
            width: 0%;
            transition: width 0.3s;
        }
        .result {
            margin-top: 20px;
            padding: 20px;
            background: #f9f9f9;
            border-radius: 8px;
            display: none;
        }
        .warning {
            background: #fff3cd;
            border: 1px solid #ffc107;
            padding: 15px;
            border-radius: 6px;
            margin: 20px 0;
        }
    </style>
</head>
<body>
    <div class="container">
        <h1>BAKS v2</h1>
        <p class="subtitle">Advanced Hybrid Compression System</p>
        
        <div class="tabs">
            <button class="tab active" onclick="showTab('compress')">Compress</button>
            <button class="tab" onclick="showTab('decompress')">Decompress</button>
        </div>
        
        <div id="compress-tab" class="tab-content active">
            <div class="warning">
                <strong>⚠️ Warning:</strong> Aggressive profile may cause quality loss. 
                96% compression is an ambitious target achievable only for certain data types.
            </div>
            
            <form id="compress-form" enctype="multipart/form-data">
                <div class="form-group">
                    <label>Select files or folder</label>
                    <div class="upload-area" id="upload-area">
                        <p>Drag & drop files/folder here or click to browse</p>
                        <input type="file" id="file-input" multiple style="display:none">
                        <input type="file" id="folder-input" webkitdirectory style="display:none">
                    </div>
                    <div style="margin-top: 10px;">
                        <button type="button" class="btn" onclick="document.getElementById('file-input').click()" style="margin-right: 10px; background: #28a745;">Select Files</button>
                        <button type="button" class="btn" onclick="document.getElementById('folder-input').click()" style="background: #17a2b8;">Select Folder</button>
                    </div>
                    <div id="selected-files" style="margin-top: 10px; font-size: 12px; color: #666;"></div>
                </div>
                
                <div class="form-group">
                    <label>Compression Profile</label>
                    <select id="profile" name="profile">
                        <option value="lossless">Lossless (no quality loss)</option>
                        <option value="balanced" selected>Balanced (moderate loss)</option>
                        <option value="aggressive">Aggressive (maximum compression)</option>
                    </select>
                </div>
                
                <div class="form-group">
                    <label>Quality (0-100)</label>
                    <input type="number" id="quality" name="quality" value="85" min="0" max="100">
                </div>
                
                <button type="submit" class="btn">Compress</button>
            </form>
            
            <div class="progress" id="compress-progress">
                <div class="progress-bar" id="compress-progress-bar"></div>
            </div>
            
            <div class="result" id="compress-result"></div>
        </div>
        
        <div id="decompress-tab" class="tab-content">
            <div class="warning">
                <strong>⚠️ Security:</strong> Decompressed files are never auto-executed. 
                Always scan executables with antivirus before running.
            </div>
            
            <form id="decompress-form" enctype="multipart/form-data">
                <div class="form-group">
                    <label>Select BAKS2 file</label>
                    <div class="upload-area">
                        <p>Drag & drop .baks file here or click to browse</p>
                        <input type="file" id="baks-input" accept=".baks,.baks2" style="display:none">
                    </div>
                </div>
                
                <button type="submit" class="btn">Decompress</button>
            </form>
            
            <div class="progress" id="decompress-progress">
                <div class="progress-bar" id="decompress-progress-bar"></div>
            </div>
            
            <div class="result" id="decompress-result"></div>
        </div>
    </div>
    
    <script>
        function showTab(tab) {
            document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
            document.querySelectorAll('.tab-content').forEach(c => c.classList.remove('active'));
            event.target.classList.add('active');
            document.getElementById(tab + '-tab').classList.add('active');
        }
        
        let selectedFiles = [];
        
        function updateSelectedFiles() {
            const display = document.getElementById('selected-files');
            if (selectedFiles.length === 0) {
                display.textContent = '';
                return;
            }
            const count = selectedFiles.length;
            const totalSize = selectedFiles.reduce((sum, f) => sum + f.size, 0);
            display.textContent = \`Selected: \${count} file(s), \${(totalSize / 1024 / 1024).toFixed(2)} MB\`;
        }
        
        document.getElementById('file-input').addEventListener('change', (e) => {
            const files = Array.from(e.target.files);
            selectedFiles = [...selectedFiles, ...files];
            updateSelectedFiles();
        });
        
        document.getElementById('folder-input').addEventListener('change', (e) => {
            const files = Array.from(e.target.files);
            selectedFiles = [...selectedFiles, ...files];
            updateSelectedFiles();
        });
        
        document.getElementById('upload-area').addEventListener('dragover', (e) => {
            e.preventDefault();
            e.currentTarget.classList.add('dragover');
        });
        
        document.getElementById('upload-area').addEventListener('dragleave', (e) => {
            e.currentTarget.classList.remove('dragover');
        });
        
        document.getElementById('upload-area').addEventListener('drop', (e) => {
            e.preventDefault();
            e.currentTarget.classList.remove('dragover');
            const files = Array.from(e.dataTransfer.files);
            selectedFiles = [...selectedFiles, ...files];
            updateSelectedFiles();
        });
        
        document.getElementById('compress-form').addEventListener('submit', async (e) => {
            e.preventDefault();
            const formData = new FormData();
            
            if (selectedFiles.length === 0) {
                alert('Please select files or folder');
                return;
            }
            
            for (let file of selectedFiles) {
                formData.append('files', file);
            }
            formData.append('profile', document.getElementById('profile').value);
            formData.append('quality', document.getElementById('quality').value);
            
            const progress = document.getElementById('compress-progress');
            const progressBar = document.getElementById('compress-progress-bar');
            const result = document.getElementById('compress-result');
            
            progress.style.display = 'block';
            result.style.display = 'none';
            
            try {
                const response = await fetch('/api/compress', {
                    method: 'POST',
                    body: formData
                });
                
                const data = await response.json();
                
                if (!response.ok || data.error) {
                    throw new Error(data.error || 'Compression failed');
                }
                
                if (!data.originalSize || !data.compressedSize || !data.ratio || !data.time) {
                    throw new Error('Invalid response from server');
                }
                
                progress.style.display = 'none';
                result.style.display = 'block';
                result.innerHTML = \`
                    <h3>Compression Complete!</h3>
                    <p>Original size: \${(data.originalSize / 1024 / 1024).toFixed(2)} MB</p>
                    <p>Compressed size: \${(data.compressedSize / 1024 / 1024).toFixed(2)} MB</p>
                    <p>Ratio: \${(data.ratio * 100).toFixed(2)}%</p>
                    <p>Time: \${data.time.toFixed(2)}s</p>
                    <a href="/api/download?path=\${encodeURIComponent(data.outputPath)}" class="btn" download>Download</a>
                \`;
            } catch (error) {
                progress.style.display = 'none';
                const errorMsg = error instanceof Error ? error.message : 'Unknown error';
                alert('Compression failed: ' + errorMsg);
                console.error('Compression error:', error);
            }
        });
        
        document.getElementById('decompress-form').addEventListener('submit', async (e) => {
            e.preventDefault();
            const file = document.getElementById('baks-input').files[0];
            if (!file) {
                alert('Please select a BAKS2 file');
                return;
            }
            
            const formData = new FormData();
            formData.append('file', file);
            
            const progress = document.getElementById('decompress-progress');
            const progressBar = document.getElementById('decompress-progress-bar');
            const result = document.getElementById('decompress-result');
            
            progress.style.display = 'block';
            result.style.display = 'none';
            
            try {
                const response = await fetch('/api/decompress', {
                    method: 'POST',
                    body: formData
                });
                
                const data = await response.json();
                progress.style.display = 'none';
                result.style.display = 'block';
                result.innerHTML = \`
                    <h3>Decompression Complete!</h3>
                    <p>Files extracted: \${data.filesExtracted}</p>
                    <p>Total size: \${(data.totalSize / 1024 / 1024).toFixed(2)} MB</p>
                    <p>Time: \${data.time.toFixed(2)}s</p>
                    <p>Integrity: \${data.integrityVerified ? '✓ Verified' : '✗ Failed'}</p>
                    \${data.executablesDetected > 0 ? '<p class="warning">⚠️ ' + data.executablesDetected + ' executables detected. Scan before running!</p>' : ''}
                \`;
            } catch (error) {
                alert('Decompression failed: ' + error.message);
            }
        });
    </script>
</body>
</html>
  `);
});

// API endpoints
app.post('/api/compress', upload.array('files'), async (req, res) => {
  try {
    if (!req.files || req.files.length === 0) {
      return res.status(400).json({ error: 'No files uploaded' });
    }

    const { profile, quality } = req.body;
    const tempDir = join(process.cwd(), 'temp', `upload-${Date.now()}`);
    const outputPath = join(process.cwd(), 'temp', `output-${Date.now()}.baks`);
    
    // Create temp directory
    const { mkdirSync, writeFileSync } = await import('fs');
    const { dirname } = await import('path');
    mkdirSync(tempDir, { recursive: true });

    // Save uploaded files maintaining structure
    for (const file of req.files as Express.Multer.File[]) {
      const filePath = join(tempDir, file.originalname);
      const fileDir = dirname(filePath);
      mkdirSync(fileDir, { recursive: true });
      writeFileSync(filePath, file.buffer);
    }

    // Compress using BAKS encoder
    const { BAKSEncoder } = await import('../encoder/index.js');
    const encoder = new BAKSEncoder({
      profile: profile || 'balanced',
      outputPath,
      quality: {
        image: parseInt(quality) || 85,
        audio: parseInt(quality) || 85,
      },
      enableDeduplication: true,
      enablePerceptual: profile !== 'lossless',
    });

    const result = await encoder.compress(tempDir);

    // Cleanup temp directory
    const { rmSync } = await import('fs');
    try {
      rmSync(tempDir, { recursive: true, force: true });
    } catch (cleanupError) {
      logger.warn(`Failed to cleanup temp directory: ${cleanupError}`);
    }

    if (!result || !result.originalSize || !result.compressedSize) {
      throw new Error('Compression returned invalid result');
    }

    res.json({
      originalSize: result.originalSize,
      compressedSize: result.compressedSize,
      ratio: result.ratio,
      time: result.time,
      outputPath: result.outputPath,
    });
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    logger.error(`Compression error: ${errorMessage}`, error);
    res.status(500).json({ error: errorMessage });
  }
});

app.post('/api/decompress', upload.single('file'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'No file uploaded' });
    }

    const tempFile = join(process.cwd(), 'temp', `input-${Date.now()}.baks`);
    const outputDir = join(process.cwd(), 'temp', `decompressed-${Date.now()}`);
    
    // Save uploaded file
    const { writeFileSync, mkdirSync } = await import('fs');
    const { dirname } = await import('path');
    mkdirSync(dirname(tempFile), { recursive: true });
    writeFileSync(tempFile, req.file.buffer);

    // Decompress using BAKS decoder
    const { BAKSDecoder } = await import('../decoder/index.js');
    const decoder = new BAKSDecoder();
    const result = await decoder.decompress(tempFile, outputDir, false);

    // Cleanup temp file
    const { rmSync } = await import('fs');
    rmSync(tempFile, { force: true });

    res.json({
      filesExtracted: result.filesExtracted,
      totalSize: result.totalSize,
      time: result.time,
      integrityVerified: result.integrityVerified,
      executablesDetected: result.executablesDetected,
      outputPath: result.outputPath,
    });
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    res.status(500).json({ error: errorMessage });
  }
});

// Download endpoint
app.get('/api/download', async (req, res) => {
  try {
    const { path } = req.query;
    if (!path || typeof path !== 'string') {
      return res.status(400).json({ error: 'Path parameter required' });
    }

    const { readFileSync, statSync } = await import('fs');
    const { normalize } = await import('path');
    
    // Decode the path (it's URL encoded)
    const decodedPath = decodeURIComponent(path);
    
    // Normalize paths for comparison
    const filePath = normalize(decodedPath);
    const tempDir = normalize(join(process.cwd(), 'temp'));
    
    // Security check - ensure file is in temp directory
    // Check if normalized path starts with normalized temp directory
    if (!filePath.startsWith(tempDir)) {
      logger.warn(`Access denied: ${filePath} not in ${tempDir}`);
      return res.status(403).json({ error: 'Access denied' });
    }

    // Check if file exists
    if (!statSync(filePath).isFile()) {
      return res.status(404).json({ error: 'File not found' });
    }

    const stats = statSync(filePath);
    const fileBuffer = readFileSync(filePath);
    const fileName = filePath.split(/[/\\]/).pop() || 'download.baks';

    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
    res.setHeader('Content-Length', stats.size);
    res.send(fileBuffer);
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    logger.error(`Download error: ${errorMessage}`, error);
    res.status(500).json({ error: errorMessage });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`BAKS v2 Web UI running on http://localhost:${PORT}`);
});

