import React, { useEffect, useRef, useState, useCallback } from 'react';
import { WifiOff, RefreshCw } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';

interface Obstacle {
  x: number;
  width: number;
  height: number;
  type: 'textbook' | 'stack' | 'backpack' | 'coffee' | 'laptop';
  passed: boolean;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  color: string;
}

const OfflineGame: React.FC<{ onRetry: () => void }> = ({ onRetry }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [gameStarted, setGameStarted] = useState(false);
  const [gameOver, setGameOver] = useState(false);
  const [score, setScore] = useState(0);
  const [highScore, setHighScore] = useState(() => {
    const saved = localStorage.getItem('lockin-offline-highscore');
    return saved ? parseInt(saved, 10) : 0;
  });

  const gameStateRef = useRef({
    studentY: 0,
    studentVelocity: 0,
    isJumping: false,
    isDucking: false,
    obstacles: [] as Obstacle[],
    particles: [] as Particle[],
    groundY: 0,
    speed: 6,
    frameCount: 0,
    animationFrame: 0,
    groundOffset: 0,
    cloudOffset: 0,
  });

  const startGame = useCallback(() => {
    setGameStarted(true);
    setGameOver(false);
    setScore(0);
    gameStateRef.current = {
      studentY: 0,
      studentVelocity: 0,
      isJumping: false,
      isDucking: false,
      obstacles: [],
      particles: [],
      groundY: 0,
      speed: 6,
      frameCount: 0,
      animationFrame: 0,
      groundOffset: 0,
      cloudOffset: 0,
    };
  }, []);

  const jump = useCallback(() => {
    const state = gameStateRef.current;
    if (!state.isJumping && gameStarted && !gameOver) {
      state.isJumping = true;
      state.studentVelocity = -16;
      // Jump particles
      for (let i = 0; i < 5; i++) {
        state.particles.push({
          x: 90,
          y: state.groundY,
          vx: (Math.random() - 0.5) * 3,
          vy: Math.random() * -2,
          life: 20,
          color: 'rgba(255,255,255,0.5)',
        });
      }
    } else if (!gameStarted) {
      startGame();
    } else if (gameOver) {
      startGame();
    }
  }, [gameStarted, gameOver, startGame]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space' || e.code === 'ArrowUp') {
        e.preventDefault();
        jump();
      }
      if (e.code === 'ArrowDown' && gameStarted && !gameOver) {
        gameStateRef.current.isDucking = true;
      }
    };
    
    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'ArrowDown') {
        gameStateRef.current.isDucking = false;
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
    };
  }, [jump, gameStarted, gameOver]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const width = canvas.width;
    const height = canvas.height;
    const groundY = height - 80;
    gameStateRef.current.groundY = groundY;

    const studentWidth = 32;
    const studentHeight = 48;
    const studentX = 80;

    // Pixel art drawing helper
    const drawPixel = (x: number, y: number, size: number, color: string) => {
      ctx.fillStyle = color;
      ctx.fillRect(Math.floor(x), Math.floor(y), size, size);
    };

    // Draw pixel art student
    const drawStudent = (baseX: number, baseY: number, frame: number, isDucking: boolean) => {
      const p = 3; // pixel size
      const y = baseY + (isDucking ? 16 : 0);
      const h = isDucking ? 32 : 48;
      
      // Colors
      const skin = '#ffdbac';
      const hair = '#4a3728';
      const shirt = '#6366f1'; // Accent color
      const pants = '#374151';
      const shoes = '#1f2937';
      const bookRed = '#ef4444';
      const bookBlue = '#3b82f6';
      const bookGreen = '#22c55e';
      
      if (isDucking) {
        // Ducking pose - student crouched
        // Head (slightly forward)
        drawPixel(baseX + 4*p, y, p*4, hair);
        drawPixel(baseX + 3*p, y + p, p*6, hair);
        drawPixel(baseX + 4*p, y + 2*p, p*4, skin);
        drawPixel(baseX + 5*p, y + 3*p, p*2, skin);
        
        // Body (horizontal)
        drawPixel(baseX + 2*p, y + 4*p, p*6, shirt);
        drawPixel(baseX + 2*p, y + 5*p, p*6, shirt);
        
        // Legs tucked
        drawPixel(baseX + p, y + 6*p, p*3, pants);
        drawPixel(baseX + p, y + 7*p, p*2, shoes);
      } else {
        // Standing/running pose
        // Hair
        drawPixel(baseX + 3*p, y, p*5, hair);
        drawPixel(baseX + 2*p, y + p, p*7, hair);
        drawPixel(baseX + 2*p, y + 2*p, p*7, hair);
        
        // Face
        drawPixel(baseX + 3*p, y + 3*p, p*5, skin);
        drawPixel(baseX + 3*p, y + 4*p, p*5, skin);
        drawPixel(baseX + 4*p, y + 5*p, p*3, skin);
        
        // Eyes
        drawPixel(baseX + 4*p, y + 3*p, p, '#1f2937');
        drawPixel(baseX + 6*p, y + 3*p, p, '#1f2937');
        
        // Body/shirt
        drawPixel(baseX + 3*p, y + 6*p, p*5, shirt);
        drawPixel(baseX + 2*p, y + 7*p, p*7, shirt);
        drawPixel(baseX + 2*p, y + 8*p, p*7, shirt);
        drawPixel(baseX + 3*p, y + 9*p, p*5, shirt);
        
        // Arms holding books
        drawPixel(baseX + 8*p, y + 7*p, p*2, skin);
        drawPixel(baseX + 9*p, y + 8*p, p*2, skin);
        
        // Books stack
        drawPixel(baseX + 9*p, y + 5*p, p*3, bookRed);
        drawPixel(baseX + 9*p, y + 6*p, p*3, bookBlue);
        drawPixel(baseX + 9*p, y + 7*p, p*3, bookGreen);
        
        // Pants
        drawPixel(baseX + 3*p, y + 10*p, p*5, pants);
        drawPixel(baseX + 3*p, y + 11*p, p*5, pants);
        
        // Legs (animated)
        if (frame % 2 === 0) {
          drawPixel(baseX + 3*p, y + 12*p, p*2, pants);
          drawPixel(baseX + 6*p, y + 12*p, p*2, pants);
          drawPixel(baseX + 3*p, y + 13*p, p*2, shoes);
          drawPixel(baseX + 7*p, y + 13*p, p*2, shoes);
        } else {
          drawPixel(baseX + 4*p, y + 12*p, p*2, pants);
          drawPixel(baseX + 5*p, y + 12*p, p*2, pants);
          drawPixel(baseX + 3*p, y + 13*p, p*2, shoes);
          drawPixel(baseX + 6*p, y + 13*p, p*2, shoes);
        }
      }
    };

    // Draw obstacles with pixel art
    const drawObstacle = (obstacle: Obstacle) => {
      const p = 3;
      const x = obstacle.x;
      const y = groundY - obstacle.height;
      
      switch (obstacle.type) {
        case 'textbook':
          // Single standing textbook
          ctx.fillStyle = '#dc2626';
          ctx.fillRect(x, y, obstacle.width, obstacle.height);
          ctx.fillStyle = '#991b1b';
          ctx.fillRect(x + 2, y + 3, obstacle.width - 4, 4);
          ctx.fillStyle = '#fef2f2';
          for (let i = 0; i < 3; i++) {
            ctx.fillRect(x + obstacle.width - 3, y + 8 + i * 6, 2, 4);
          }
          break;
          
        case 'stack':
          // Stack of books
          const colors = ['#ef4444', '#3b82f6', '#22c55e', '#f59e0b'];
          const bookHeight = Math.floor(obstacle.height / 4);
          colors.forEach((color, i) => {
            ctx.fillStyle = color;
            ctx.fillRect(x - i * 2, y + i * bookHeight, obstacle.width + i * 2, bookHeight - 1);
          });
          break;
          
        case 'backpack':
          // Pixel art backpack
          ctx.fillStyle = '#7c3aed';
          ctx.beginPath();
          ctx.roundRect(x, y + 5, obstacle.width, obstacle.height - 5, 4);
          ctx.fill();
          // Pocket
          ctx.fillStyle = '#6d28d9';
          ctx.fillRect(x + 4, y + obstacle.height - 15, obstacle.width - 8, 10);
          // Straps
          ctx.fillStyle = '#4c1d95';
          ctx.fillRect(x + 3, y, 4, 8);
          ctx.fillRect(x + obstacle.width - 7, y, 4, 8);
          // Zipper
          ctx.fillStyle = '#fbbf24';
          ctx.fillRect(x + obstacle.width/2 - 1, y + 8, 2, obstacle.height - 20);
          break;
          
        case 'coffee':
          // Coffee cup
          ctx.fillStyle = '#f5f5f4';
          ctx.fillRect(x + 3, y + 8, obstacle.width - 6, obstacle.height - 8);
          // Cup top
          ctx.fillStyle = '#78350f';
          ctx.fillRect(x, y + 5, obstacle.width, 6);
          // Lid
          ctx.fillStyle = '#292524';
          ctx.fillRect(x + 2, y, obstacle.width - 4, 8);
          // Steam
          ctx.fillStyle = 'rgba(255,255,255,0.4)';
          const steamOffset = Math.sin(Date.now() / 200) * 2;
          ctx.fillRect(x + obstacle.width/2 - 2 + steamOffset, y - 8, 3, 6);
          ctx.fillRect(x + obstacle.width/2 + 2 - steamOffset, y - 12, 3, 6);
          break;
          
        case 'laptop':
          // Open laptop
          // Screen
          ctx.fillStyle = '#374151';
          ctx.fillRect(x, y, obstacle.width, obstacle.height * 0.6);
          ctx.fillStyle = '#1e40af';
          ctx.fillRect(x + 3, y + 3, obstacle.width - 6, obstacle.height * 0.6 - 6);
          // Screen content (code)
          ctx.fillStyle = '#22c55e';
          for (let i = 0; i < 3; i++) {
            ctx.fillRect(x + 6, y + 6 + i * 5, 8 + Math.random() * 10, 2);
          }
          // Keyboard base
          ctx.fillStyle = '#9ca3af';
          ctx.fillRect(x - 5, y + obstacle.height * 0.6, obstacle.width + 10, obstacle.height * 0.4);
          ctx.fillStyle = '#6b7280';
          for (let row = 0; row < 2; row++) {
            for (let col = 0; col < 5; col++) {
              ctx.fillRect(x - 2 + col * 8, y + obstacle.height * 0.6 + 4 + row * 6, 5, 4);
            }
          }
          break;
      }
    };

    // Draw clouds
    const drawCloud = (x: number, y: number, size: number) => {
      ctx.fillStyle = 'rgba(255,255,255,0.1)';
      ctx.beginPath();
      ctx.arc(x, y, size, 0, Math.PI * 2);
      ctx.arc(x + size * 0.8, y - size * 0.3, size * 0.7, 0, Math.PI * 2);
      ctx.arc(x + size * 1.5, y, size * 0.8, 0, Math.PI * 2);
      ctx.fill();
    };

    let animationId: number;
    let lastTime = 0;

    const gameLoop = (currentTime: number) => {
      const deltaTime = currentTime - lastTime;
      if (deltaTime < 16) {
        animationId = requestAnimationFrame(gameLoop);
        return;
      }
      lastTime = currentTime;

      ctx.clearRect(0, 0, width, height);

      // Draw gradient background
      const gradient = ctx.createLinearGradient(0, 0, 0, height);
      gradient.addColorStop(0, '#0f0f1a');
      gradient.addColorStop(0.5, '#1a1a2e');
      gradient.addColorStop(1, '#16213e');
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, width, height);

      // Draw stars
      ctx.fillStyle = 'rgba(255,255,255,0.3)';
      for (let i = 0; i < 30; i++) {
        const starX = (i * 73) % width;
        const starY = (i * 37) % (groundY - 50);
        ctx.fillRect(starX, starY, 2, 2);
      }

      // Draw clouds
      const state = gameStateRef.current;
      state.cloudOffset = (state.cloudOffset + 0.3) % (width + 200);
      drawCloud(width - state.cloudOffset, 60, 25);
      drawCloud(width - state.cloudOffset + 300, 100, 20);
      drawCloud(width - state.cloudOffset + 500, 50, 30);

      // Draw ground
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(0, groundY, width, height - groundY);
      
      // Ground line with accent color
      ctx.strokeStyle = 'rgba(99, 102, 241, 0.6)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(0, groundY);
      ctx.lineTo(width, groundY);
      ctx.stroke();

      // Draw ground texture (moving dashes)
      ctx.strokeStyle = 'rgba(99, 102, 241, 0.2)';
      ctx.lineWidth = 1;
      state.groundOffset = (state.groundOffset + state.speed) % 20;
      for (let x = -state.groundOffset; x < width; x += 20) {
        ctx.beginPath();
        ctx.moveTo(x, groundY + 15);
        ctx.lineTo(x + 10, groundY + 15);
        ctx.stroke();
      }

      // Draw decorative dots
      ctx.fillStyle = 'rgba(99, 102, 241, 0.15)';
      for (let x = -state.groundOffset * 2; x < width; x += 40) {
        ctx.beginPath();
        ctx.arc(x, groundY + 40, 3, 0, Math.PI * 2);
        ctx.fill();
      }

      if (!gameStarted) {
        // Draw student standing
        drawStudent(studentX, groundY - studentHeight, 0, false);
        
        // Instructions panel
        ctx.fillStyle = 'rgba(30, 41, 59, 0.9)';
        ctx.beginPath();
        ctx.roundRect(width/2 - 180, height/2 - 80, 360, 140, 16);
        ctx.fill();
        ctx.strokeStyle = 'rgba(99, 102, 241, 0.5)';
        ctx.lineWidth = 2;
        ctx.stroke();
        
        ctx.fillStyle = '#f8fafc';
        ctx.font = 'bold 22px system-ui';
        ctx.textAlign = 'center';
        ctx.fillText('No Internet Connection', width / 2, height / 2 - 40);
        
        ctx.font = '15px system-ui';
        ctx.fillStyle = 'rgba(248, 250, 252, 0.7)';
        ctx.fillText('Press SPACE or tap to start!', width / 2, height / 2);
        ctx.fillText('Jump over obstacles • Collect points', width / 2, height / 2 + 25);
        
        // Blinking prompt
        if (Math.floor(Date.now() / 500) % 2 === 0) {
          ctx.fillStyle = '#6366f1';
          ctx.fillText('▶ START', width / 2, height / 2 + 55);
        }
        
        animationId = requestAnimationFrame(gameLoop);
        return;
      }

      if (gameOver) {
        // Draw fallen student
        ctx.save();
        ctx.translate(studentX + 16, groundY - 10);
        ctx.rotate(Math.PI / 2);
        drawStudent(-24, -16, 0, false);
        ctx.restore();
        
        // Scattered books
        ctx.fillStyle = '#ef4444';
        ctx.fillRect(studentX + 50, groundY - 8, 12, 8);
        ctx.fillStyle = '#3b82f6';
        ctx.fillRect(studentX + 65, groundY - 6, 10, 6);
        ctx.fillStyle = '#22c55e';
        ctx.fillRect(studentX + 40, groundY - 5, 8, 5);
        
        // Game over panel
        ctx.fillStyle = 'rgba(30, 41, 59, 0.95)';
        ctx.beginPath();
        ctx.roundRect(width/2 - 160, height/2 - 90, 320, 160, 16);
        ctx.fill();
        ctx.strokeStyle = 'rgba(239, 68, 68, 0.5)';
        ctx.lineWidth = 2;
        ctx.stroke();
        
        ctx.fillStyle = '#f8fafc';
        ctx.font = 'bold 28px system-ui';
        ctx.textAlign = 'center';
        ctx.fillText('GAME OVER', width / 2, height / 2 - 45);
        
        ctx.font = 'bold 20px system-ui';
        ctx.fillText(`Score: ${score}`, width / 2, height / 2 - 10);
        
        if (score >= highScore && score > 0) {
          ctx.fillStyle = '#fbbf24';
          ctx.font = '16px system-ui';
          ctx.fillText('🏆 NEW HIGH SCORE!', width / 2, height / 2 + 20);
        } else {
          ctx.fillStyle = 'rgba(248, 250, 252, 0.6)';
          ctx.font = '14px system-ui';
          ctx.fillText(`High Score: ${highScore}`, width / 2, height / 2 + 20);
        }
        
        ctx.fillStyle = 'rgba(248, 250, 252, 0.7)';
        ctx.font = '14px system-ui';
        ctx.fillText('Press SPACE to play again', width / 2, height / 2 + 50);
        
        return;
      }

      // Update student position (smooth jumping physics)
      if (state.isJumping) {
        state.studentVelocity += 0.9; // gravity
        state.studentY += state.studentVelocity;
        
        if (state.studentY >= 0) {
          state.studentY = 0;
          state.isJumping = false;
          state.studentVelocity = 0;
          // Landing particles
          for (let i = 0; i < 3; i++) {
            state.particles.push({
              x: studentX + Math.random() * 30,
              y: groundY,
              vx: (Math.random() - 0.5) * 2,
              vy: -Math.random() * 2,
              life: 15,
              color: 'rgba(99, 102, 241, 0.5)',
            });
          }
        }
      }

      // Spawn obstacles
      state.frameCount++;
      const spawnRate = Math.max(80, 150 - Math.floor(score / 3));
      if (state.frameCount % spawnRate === 0) {
        const types: Obstacle['type'][] = ['textbook', 'stack', 'backpack', 'coffee', 'laptop'];
        const type = types[Math.floor(Math.random() * types.length)];
        const sizes: Record<Obstacle['type'], { w: number; h: number }> = {
          textbook: { w: 15, h: 40 },
          stack: { w: 30, h: 35 },
          backpack: { w: 28, h: 38 },
          coffee: { w: 18, h: 45 },
          laptop: { w: 40, h: 30 },
        };
        const obstacle: Obstacle = {
          x: width + 20,
          width: sizes[type].w,
          height: sizes[type].h,
          type,
          passed: false,
        };
        state.obstacles.push(obstacle);
      }

      // Update obstacles
      state.obstacles = state.obstacles.filter(obs => {
        obs.x -= state.speed;
        
        // Score when passing obstacle
        if (!obs.passed && obs.x + obs.width < studentX) {
          obs.passed = true;
          setScore(s => s + 1);
          // Score particles
          state.particles.push({
            x: studentX + 20,
            y: groundY - studentHeight - 20,
            vx: 0,
            vy: -2,
            life: 30,
            color: '#22c55e',
          });
        }
        
        return obs.x > -60;
      });

      // Update particles
      state.particles = state.particles.filter(p => {
        p.x += p.vx;
        p.y += p.vy;
        p.life--;
        return p.life > 0;
      });

      // Check collisions
      const duckOffset = state.isDucking ? 16 : 0;
      const studentRect = {
        x: studentX + 8,
        y: groundY - studentHeight + state.studentY + 8 + duckOffset,
        width: studentWidth - 8,
        height: (state.isDucking ? 32 : studentHeight) - 12,
      };

      for (const obs of state.obstacles) {
        const obsRect = {
          x: obs.x + 4,
          y: groundY - obs.height + 4,
          width: obs.width - 8,
          height: obs.height - 8,
        };

        if (
          studentRect.x < obsRect.x + obsRect.width &&
          studentRect.x + studentRect.width > obsRect.x &&
          studentRect.y < obsRect.y + obsRect.height &&
          studentRect.y + studentRect.height > obsRect.y
        ) {
          setGameOver(true);
          if (score > highScore) {
            setHighScore(score);
            localStorage.setItem('lockin-offline-highscore', score.toString());
          }
          // Crash particles
          for (let i = 0; i < 10; i++) {
            state.particles.push({
              x: studentX + Math.random() * 30,
              y: groundY - studentHeight / 2,
              vx: (Math.random() - 0.5) * 8,
              vy: (Math.random() - 0.5) * 8,
              life: 25,
              color: ['#ef4444', '#3b82f6', '#22c55e', '#fbbf24'][Math.floor(Math.random() * 4)],
            });
          }
          return;
        }
      }

      // Increase speed over time
      if (state.frameCount % 600 === 0) {
        state.speed = Math.min(14, state.speed + 0.5);
      }

      // Animation frame for running
      if (state.frameCount % 6 === 0) {
        state.animationFrame = (state.animationFrame + 1) % 2;
      }

      // Draw particles
      for (const p of state.particles) {
        ctx.fillStyle = p.color;
        ctx.globalAlpha = p.life / 30;
        ctx.fillRect(p.x, p.y, 4, 4);
      }
      ctx.globalAlpha = 1;

      // Draw student
      drawStudent(studentX, groundY - (state.isDucking ? 32 : studentHeight) + state.studentY, 
                  state.isJumping ? 0 : state.animationFrame, state.isDucking);

      // Draw jump shadow
      if (state.studentY < 0) {
        ctx.fillStyle = 'rgba(0,0,0,0.2)';
        ctx.beginPath();
        ctx.ellipse(studentX + 16, groundY - 2, 20 * (1 + state.studentY / 200), 5, 0, 0, Math.PI * 2);
        ctx.fill();
      }

      // Draw obstacles
      for (const obs of state.obstacles) {
        drawObstacle(obs);
      }

      // Draw score with glow
      ctx.shadowColor = '#6366f1';
      ctx.shadowBlur = 10;
      ctx.fillStyle = '#f8fafc';
      ctx.font = 'bold 24px monospace';
      ctx.textAlign = 'right';
      ctx.fillText(`${score}`, width - 25, 45);
      ctx.shadowBlur = 0;
      
      ctx.font = '12px system-ui';
      ctx.fillStyle = 'rgba(248, 250, 252, 0.5)';
      ctx.fillText(`HI ${highScore}`, width - 25, 65);

      // Draw speed indicator
      ctx.fillStyle = 'rgba(99, 102, 241, 0.3)';
      ctx.fillRect(25, 30, 60, 8);
      ctx.fillStyle = '#6366f1';
      ctx.fillRect(25, 30, Math.min(60, (state.speed - 6) / 8 * 60), 8);

      animationId = requestAnimationFrame(gameLoop);
    };

    animationId = requestAnimationFrame(gameLoop);

    return () => {
      if (animationId) {
        cancelAnimationFrame(animationId);
      }
    };
  }, [gameStarted, gameOver, score, highScore, startGame]);

  return (
    <div 
      className="w-full h-full flex flex-col items-center justify-center select-none"
      style={{ 
        background: 'linear-gradient(180deg, #0f0f1a 0%, #1a1a2e 50%, #16213e 100%)',
      }}
      onClick={jump}
    >
      {/* Header */}
      <motion.div 
        className="flex items-center gap-3 mb-6"
        initial={{ opacity: 0, y: -20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.2 }}
      >
        <div 
          className="p-3 rounded-xl"
          style={{ background: 'rgba(99, 102, 241, 0.2)' }}
        >
          <WifiOff className="w-6 h-6 text-[#6366f1]" />
        </div>
        <div>
          <h1 className="text-xl font-bold text-white/90">You're Offline</h1>
          <p className="text-xs text-white/40">Check your connection and try again</p>
        </div>
      </motion.div>
      
      {/* Game Container */}
      <motion.div 
        className="relative rounded-2xl overflow-hidden"
        style={{ 
          boxShadow: '0 0 60px rgba(99, 102, 241, 0.2), 0 25px 50px -12px rgba(0, 0, 0, 0.5)',
          border: '1px solid rgba(99, 102, 241, 0.2)',
        }}
        initial={{ opacity: 0, scale: 0.95 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ delay: 0.3 }}
      >
        <canvas
          ref={canvasRef}
          width={700}
          height={350}
          className="cursor-pointer"
          style={{ display: 'block' }}
        />
        
        {/* Overlay glow effects */}
        <div 
          className="absolute inset-0 pointer-events-none"
          style={{
            background: 'radial-gradient(ellipse at 50% 100%, rgba(99, 102, 241, 0.1) 0%, transparent 50%)',
          }}
        />
      </motion.div>
      
      {/* Controls */}
      <motion.div 
        className="mt-6 flex items-center gap-4"
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.4 }}
      >
        <button
          onClick={(e) => {
            e.stopPropagation();
            onRetry();
          }}
          className="px-5 py-2.5 rounded-xl text-white/90 hover:text-white transition-all hover:brightness-110 flex items-center gap-2 font-medium"
          style={{ 
            background: 'linear-gradient(135deg, #6366f1 0%, #8b5cf6 100%)',
            boxShadow: '0 4px 15px rgba(99, 102, 241, 0.3)',
          }}
        >
          <RefreshCw className="w-4 h-4" />
          Retry Connection
        </button>
      </motion.div>
      
      {/* Instructions */}
      <motion.div 
        className="mt-4 flex items-center gap-6 text-xs text-white/30"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ delay: 0.5 }}
      >
        <span className="flex items-center gap-1.5">
          <kbd className="px-1.5 py-0.5 rounded bg-white/10 text-white/50 font-mono">SPACE</kbd>
          Jump
        </span>
        <span className="flex items-center gap-1.5">
          <kbd className="px-1.5 py-0.5 rounded bg-white/10 text-white/50 font-mono">↓</kbd>
          Duck
        </span>
        <span className="flex items-center gap-1.5">
          <kbd className="px-1.5 py-0.5 rounded bg-white/10 text-white/50 font-mono">TAP</kbd>
          Jump
        </span>
      </motion.div>
    </div>
  );
};

export default OfflineGame;
