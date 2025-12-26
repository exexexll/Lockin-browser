const sharp = require('sharp');
const path = require('path');

const WIDTH = 540;
const HEIGHT = 380;

// Create a beautiful gradient background for the DMG installer
async function createDMGBackground() {
  // Create SVG with gradient background matching the Lockin brand
  const svg = `
    <svg width="${WIDTH}" height="${HEIGHT}" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" style="stop-color:#0a0a0f"/>
          <stop offset="50%" style="stop-color:#12121a"/>
          <stop offset="100%" style="stop-color:#0a0a0f"/>
        </linearGradient>
        <linearGradient id="accent" x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" style="stop-color:transparent"/>
          <stop offset="50%" style="stop-color:#6366f140"/>
          <stop offset="100%" style="stop-color:transparent"/>
        </linearGradient>
        <radialGradient id="glow" cx="50%" cy="30%" r="60%">
          <stop offset="0%" style="stop-color:#6366f130"/>
          <stop offset="100%" style="stop-color:transparent"/>
        </radialGradient>
      </defs>
      
      <!-- Dark background -->
      <rect width="100%" height="100%" fill="url(#bg)"/>
      
      <!-- Subtle glow at top -->
      <rect width="100%" height="100%" fill="url(#glow)"/>
      
      <!-- Top accent line -->
      <rect x="0" y="0" width="100%" height="2" fill="url(#accent)"/>
      
      <!-- Bottom accent line -->
      <rect x="0" y="${HEIGHT - 2}" width="100%" height="2" fill="url(#accent)"/>
      
      <!-- Subtle grid pattern -->
      <pattern id="grid" width="40" height="40" patternUnits="userSpaceOnUse">
        <path d="M 40 0 L 0 0 0 40" fill="none" stroke="#ffffff08" stroke-width="0.5"/>
      </pattern>
      <rect width="100%" height="100%" fill="url(#grid)"/>
      
      <!-- "Drag to Applications" arrow hint area (subtle) -->
      <text x="270" y="340" font-family="system-ui, -apple-system, sans-serif" font-size="13" fill="#ffffff60" text-anchor="middle">
        Drag to Applications to install
      </text>
      
      <!-- Arrow -->
      <path d="M 200 320 L 340 320" stroke="#ffffff30" stroke-width="1.5" stroke-dasharray="4,4"/>
      <path d="M 330 315 L 340 320 L 330 325" stroke="#ffffff30" stroke-width="1.5" fill="none"/>
    </svg>
  `;

  const outputPath = path.join(__dirname, '..', 'assets', 'dmg-background.png');
  
  await sharp(Buffer.from(svg))
    .png()
    .toFile(outputPath);

  console.log(`✅ DMG background created at: ${outputPath}`);
}

createDMGBackground().catch(console.error);

