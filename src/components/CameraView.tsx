import React, { useEffect, useRef, useState } from 'react';
import { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision';
import { FloatingUI } from './FloatingUI';
import { Stroke, SnowParticle, ToolType, Point } from '../types';
import { 
  playHoverTick, 
  playSelectSound, 
  playToggleSound, 
  playDissipateSound 
} from '../utils/audio';
import { 
  Camera, 
  Loader2, 
  RefreshCw, 
  Sparkles, 
  Download, 
  Undo, 
  Trash2,
  AlertCircle
} from 'lucide-react';

export const CameraView: React.FC = () => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  
  // App states
  const [loading, setLoading] = useState(true);
  const [loadingProgress, setLoadingProgress] = useState('初始化引擎...');
  const [cameraActive, setCameraActive] = useState(false);
  const [hasCameraError, setHasCameraError] = useState(false);
  const [cameraPermissionState, setCameraPermissionState] = useState<PermissionState | null>(null);

  // Gesture Painting states
  const [isUIPanelOpen, setIsUIPanelOpen] = useState(false);
  const [activeTool, setActiveTool] = useState<ToolType>('pen');
  const [activeColor, setActiveColor] = useState('#ef4444');
  const [activeSize, setActiveSize] = useState(12);
  
  // Custom interactive cursors and trackers
  const [hoveredElementId, setHoveredElementId] = useState<string | null>(null);
  const [hoverProgress, setHoverProgress] = useState(0); // 0 to 1
  const [fingertipCursor, setFingertipCursor] = useState<{ x: number; y: number; visible: boolean }>({ x: 0, y: 0, visible: false });
  const [debugMessage, setDebugMessage] = useState<string>('就绪，请伸出手掌打开面板');

  // Drawing scaling values
  const [canvasScale, setCanvasScale] = useState(1.0);
  const [canvasOffset, setCanvasOffset] = useState({ x: 0, y: 0 });
  const [isScalingState, setIsScalingState] = useState(false);

  // References to keep state updated in high frequency loop
  const strokesRef = useRef<Stroke[]>([]);
  const currentStrokeRef = useRef<Stroke | null>(null);
  const snowParticlesRef = useRef<SnowParticle[]>([]);
  const lastStateRef = useRef({
    isUIPanelOpen: false,
    activeTool: 'pen' as ToolType,
    activeColor: '#ef4444',
    activeSize: 12,
    hoveredElementId: null as string | null,
    hoverProgress: 0,
    palmDetectionCooldown: 0,
    dissipateDetectionCooldown: 0,
    canvasScale: 1.0,
    canvasOffset: { x: 0, y: 0 },
    isZooming: false,
    initialZoomDistance: 0,
    initialZoomScale: 1.0,
    lastFrameTime: Date.now(),
    isPinching: false,  // state for Schmitt trigger (flicker prevention)
    palmHoldTimer: 0    // stable open-palm hold duration
  });

  // Synced references for loop read-access
  useEffect(() => {
    lastStateRef.current.isUIPanelOpen = isUIPanelOpen;
    lastStateRef.current.activeTool = activeTool;
    lastStateRef.current.activeColor = activeColor;
    lastStateRef.current.activeSize = activeSize;
    lastStateRef.current.hoveredElementId = hoveredElementId;
    lastStateRef.current.hoverProgress = hoverProgress;
    lastStateRef.current.canvasScale = canvasScale;
    lastStateRef.current.canvasOffset = canvasOffset;
  }, [isUIPanelOpen, activeTool, activeColor, activeSize, hoveredElementId, hoverProgress, canvasScale, canvasOffset]);

  // Handle explicit component actions (Undo / Clear Canvas)
  const handleUndo = () => {
    strokesRef.current = strokesRef.current.slice(0, -1);
    setDebugMessage('已撤销上一步写字');
  };

  const handleClearAll = () => {
    strokesRef.current = [];
    snowParticlesRef.current = [];
    setCanvasScale(1.0);
    setCanvasOffset({ x: 0, y: 0 });
    setDebugMessage('画布已全部清空');
  };

  // Convert strokes coordinates for zoom mapping
  const mapPointToCanvas = (point: Point, scale: number, offset: { x: number; y: number }, width: number, height: number) => {
    // Normal coordinate to original frame coordinates, then applies screen scaling transformations
    return {
      x: (point.x * width - width / 2) * scale + width / 2 + offset.x,
      y: (point.y * height - height / 2) * scale + height / 2 + offset.y
    };
  };

  // Distance helper
  const getDistance = (p1: any, p2: any) => {
    return Math.sqrt(Math.pow(p1.x - p2.x, 2) + Math.pow(p1.y - p2.y, 2) + Math.pow(p1.z - p2.z, 2));
  };

  // Highly robust 2D distance helper for stable gesture interactions (avoiding noisy Z-dimension)
  const getDistance2D = (p1: any, p2: any) => {
    return Math.sqrt(Math.pow(p1.x - p2.x, 2) + Math.pow(p1.y - p2.y, 2));
  };

  // Initialize MediaPipe HandLandmarker & Camera
  useEffect(() => {
    let handLandmarker: HandLandmarker | null = null;
    let animationFrameId: number;
    let activeStream: MediaStream | null = null;

    const setupEngine = async () => {
      try {
        setLoadingProgress('加载 MediaPipe 视觉模型...');
        const vision = await FilesetResolver.forVisionTasks(
          "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.8/wasm"
        );

        handLandmarker = await HandLandmarker.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath: "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task",
            delegate: "GPU"
          },
          runningMode: "VIDEO",
          numHands: 2
        });

        setLoadingProgress('正在请求摄像头权限...');
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            width: { ideal: 1280 },
            height: { ideal: 720 },
            facingMode: 'user'
          },
          audio: false
        });

        activeStream = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.onloadedmetadata = () => {
            videoRef.current?.play();
            setCameraActive(true);
            setLoading(false);
          };
        }
      } catch (err) {
        console.error("Engine loading failed", err);
        setHasCameraError(true);
        setLoading(false);
      }
    };

    setupEngine();

    // The high-performance tick loop
    const runDetection = () => {
      if (!videoRef.current || !canvasRef.current || !handLandmarker) {
        animationFrameId = requestAnimationFrame(runDetection);
        return;
      }

      const video = videoRef.current;
      const canvas = canvasRef.current;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      // Handle structural canvas resize fluidly
      if (canvas.width !== canvas.clientWidth || canvas.height !== canvas.clientHeight) {
        canvas.width = canvas.clientWidth;
        canvas.height = canvas.clientHeight;
      }

      const width = canvas.width;
      const height = canvas.height;
      const now = Date.now();
      const deltaTime = (now - lastStateRef.current.lastFrameTime) / 1000;
      lastStateRef.current.lastFrameTime = now;

      // Decrease gesture cool down timers safely
      if (lastStateRef.current.palmDetectionCooldown > 0) {
        lastStateRef.current.palmDetectionCooldown -= deltaTime;
      }
      if (lastStateRef.current.dissipateDetectionCooldown > 0) {
        lastStateRef.current.dissipateDetectionCooldown -= deltaTime;
      }

      // 1. Detect Hand Landmarks
      let results: any = null;
      if (video.readyState >= 2) { // 2 = HAVE_CURRENT_DATA, ensures working when state is HAVE_FUTURE_DATA (3) or HAVE_ENOUGH_DATA (4)
        results = handLandmarker.detectForVideo(video, now);
      }

      // Draw mirrored background video frames on canvas to maintain standard visibility
      ctx.save();
      ctx.scale(-1, 1);
      ctx.drawImage(video, -width, 0, width, height);
      ctx.restore();

      // Draw highly engaging background vignette with low-opacity overlay for absolute contrast
      ctx.fillStyle = 'rgba(15, 23, 42, 0.45)';
      ctx.fillRect(0, 0, width, height);

      // Render Active Writing (Strokes and Snowflakes) background layer
      // Draw Strokes
      strokesRef.current.forEach((stroke) => {
        if (stroke.points.length < 2) return;
        ctx.beginPath();
        ctx.strokeStyle = stroke.color;
        ctx.lineWidth = stroke.size * lastStateRef.current.canvasScale;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';

        // Set eraser composition modes elegantly
        if (stroke.isEraser) {
          ctx.globalCompositeOperation = 'destination-out';
          ctx.strokeStyle = 'rgba(0,0,0,1)';
        } else {
          ctx.globalCompositeOperation = 'source-over';
        }

        const startPt = mapPointToCanvas(stroke.points[0], lastStateRef.current.canvasScale, lastStateRef.current.canvasOffset, width, height);
        ctx.moveTo(startPt.x, startPt.y);

        for (let i = 1; i < stroke.points.length; i++) {
          const pt = mapPointToCanvas(stroke.points[i], lastStateRef.current.canvasScale, lastStateRef.current.canvasOffset, width, height);
          ctx.lineTo(pt.x, pt.y);
        }
        ctx.stroke();
      });
      ctx.globalCompositeOperation = 'source-over'; // dynamic reset

      // Process and Draw Active/Current Stroke
      if (currentStrokeRef.current && currentStrokeRef.current.points.length > 1) {
        const stroke = currentStrokeRef.current;
        ctx.beginPath();
        ctx.strokeStyle = stroke.color;
        ctx.lineWidth = stroke.size * lastStateRef.current.canvasScale;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        
        if (stroke.isEraser) {
          ctx.globalCompositeOperation = 'destination-out';
        }
        
        const startPt = mapPointToCanvas(stroke.points[0], lastStateRef.current.canvasScale, lastStateRef.current.canvasOffset, width, height);
        ctx.moveTo(startPt.x, startPt.y);

        for (let i = 1; i < stroke.points.length; i++) {
          const pt = mapPointToCanvas(stroke.points[i], lastStateRef.current.canvasScale, lastStateRef.current.canvasOffset, width, height);
          ctx.lineTo(pt.x, pt.y);
        }
        ctx.stroke();
      }
      ctx.globalCompositeOperation = 'source-over'; // always fallback safely

      // Update & Render beautiful falling snowflakes
      const activeSnow = snowParticlesRef.current;
      const updatedSnow: SnowParticle[] = [];
      activeSnow.forEach((p) => {
        p.y += p.vy;
        p.swayOffset += p.swaySpeed;
        p.x += p.vx + Math.sin(p.swayOffset) * p.swayAmp;
        p.alpha -= 0.006; // fade out speed

        if (p.alpha > 0 && p.y < height && p.x > 0 && p.x < width) {
          ctx.save();
          ctx.globalAlpha = p.alpha;
          ctx.fillStyle = p.color;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
          updatedSnow.push(p);
        }
      });
      snowParticlesRef.current = updatedSnow;

      // 2. Gesture classification and rendering overlays
      let indexCursorVisible = false;
      let targetCursorPos = { x: 0, y: 0 };
      let anyPalmDetectedInFrame = false;
      let anyDissipateDetectedInFrame = false;

      let leftHandIndex: any = null;
      let rightHandIndex: any = null;

      if (results && results.landmarks && results.landmarks.length > 0) {
        setFingertipCursor(prev => ({ ...prev, visible: false }));

        results.landmarks.forEach((landmarks: any[], index: number) => {
          // Identify Handedness (Mirroring mapping: MediaPipe left/right maps to screen coordinates)
          const classification = results.handednesses[index][0];
          const isLeftHand = classification.categoryName === 'Left';

          // Standardize landmarks mirroring: flip x coordinate perfectly so movements sync with mirror preview
          const normalizedLandmarks = landmarks.map(lm => ({
            x: 1 - lm.x, // mirror x coordinate
            y: lm.y,
            z: lm.z
          }));

          // Track knuckles for distance calculations
          const wrist = normalizedLandmarks[0];
          const thumbTip = normalizedLandmarks[4];
          const indexTip = normalizedLandmarks[8];
          const indexPip = normalizedLandmarks[6];
          const middleTip = normalizedLandmarks[12];
          const middlePip = normalizedLandmarks[10];
          const ringTip = normalizedLandmarks[16];
          const ringPip = normalizedLandmarks[14];
          const pinkyTip = normalizedLandmarks[20];
          const pinkyPip = normalizedLandmarks[18];

          // Skeleton line setup below
          ctx.strokeStyle = isLeftHand ? 'rgba(52, 211, 153, 0.45)' : 'rgba(129, 140, 248, 0.45)';
          ctx.lineWidth = 2;
          
          // Connect joints paths
          const connectJoints = (indices: number[]) => {
            ctx.beginPath();
            ctx.moveTo(normalizedLandmarks[indices[0]].x * width, normalizedLandmarks[indices[0]].y * height);
            for (let i = 1; i < indices.length; i++) {
              ctx.lineTo(normalizedLandmarks[indices[i]].x * width, normalizedLandmarks[indices[i]].y * height);
            }
            ctx.stroke();
          };

          // Draw skeleton paths beautifully
          connectJoints([0, 1, 2, 3, 4]);       // Thumb
          connectJoints([0, 5, 6, 7, 8]);       // Index
          connectJoints([0, 9, 10, 11, 12]);    // Middle
          connectJoints([0, 13, 14, 15, 16]);   // Ring
          connectJoints([0, 17, 18, 19, 20]);   // Pinky
          connectJoints([5, 9, 13, 17, 0]);     // Palm boundary loop and wrist connection

          // Draw key points with beautiful miniature outer glow circles
          normalizedLandmarks.forEach((lm) => {
            ctx.fillStyle = isLeftHand ? '#34d399' : '#818cf8';
            ctx.beginPath();
            ctx.arc(lm.x * width, lm.y * height, 3, 0, Math.PI * 2);
            ctx.fill();
          });

          // A. GESTURE 1: Open Palm (手掌)
          // 2D extension checks relative to knuckles (MCP) or PIP
          const isIndexExtended = getDistance2D(wrist, indexTip) > getDistance2D(wrist, indexPip) * 1.05;
          const isMiddleExtended = getDistance2D(wrist, middleTip) > getDistance2D(wrist, middlePip) * 1.05;
          const isRingExtended = getDistance2D(wrist, ringTip) > getDistance2D(wrist, ringPip) * 1.05;
          const isPinkyExtended = getDistance2D(wrist, pinkyTip) > getDistance2D(wrist, pinkyPip) * 1.05;
          const isThumbExtended = getDistance2D(wrist, thumbTip) > getDistance2D(wrist, normalizedLandmarks[2]) * 1.05;

          // An open palm is defined when all 5 fingers are fully extended and spread out
          const isOpenPalm = isIndexExtended && isMiddleExtended && isRingExtended && isPinkyExtended && isThumbExtended;

          if (isOpenPalm) {
            anyPalmDetectedInFrame = true;
          }

          // B. GESTURE 4: Scissors / V-Sign (食指和中指打开 & 其他指卷缩)
          const isScissors = isIndexExtended && isMiddleExtended && !isRingExtended && !isPinkyExtended;
          if (isScissors) {
            anyDissipateDetectedInFrame = true;
          }

          // Gesture 3 setup: Save Index tips for dual-hand zoom computing only if in zoom posture (index extended, others folded)
          const isZoomPosture = isIndexExtended && !isMiddleExtended && !isRingExtended && !isPinkyExtended;
          if (isZoomPosture) {
            if (isLeftHand) leftHandIndex = indexTip;
            else rightHandIndex = indexTip;
          }

          // C. GESTURE 2: Index + Thumb pinch together (写字)
          const pinchDist = getDistance2D(indexTip, thumbTip);
          
          // Measure hand key reference length (wrist to middle MCP, landmark 9)
          const handScale = getDistance2D(wrist, normalizedLandmarks[9]) || 0.15;
          const pinchRatio = pinchDist / handScale;
          
          // Tightened Schmitt Trigger thresholds for realistic calligraphy trigger! 
          // Start drawing requires a close pinch (< 0.155), must keep it tight (< 0.23) to remain writing.
          let isPinching = false;
          if (lastStateRef.current.isPinching) {
            isPinching = pinchRatio < 0.23;
          } else {
            isPinching = pinchRatio < 0.155;
          }
          lastStateRef.current.isPinching = isPinching;

          // Set primary cursor to the midpoint between index tip and thumb tip (highly natural & accurate pen tip for calligraphy/writing)
          const rawDrawPt = { 
            x: (indexTip.x + thumbTip.x) / 2, 
            y: (indexTip.y + thumbTip.y) / 2 
          };
          let drawPt = { ...rawDrawPt };

          if (isPinching && currentStrokeRef.current && currentStrokeRef.current.points.length > 0) {
            const lastPt = currentStrokeRef.current.points[currentStrokeRef.current.points.length - 1];
            // Exponential moving average (Low pass filtering) with alpha=0.42 for highly responsive line tracking
            const alpha = 0.42;
            drawPt = {
              x: alpha * rawDrawPt.x + (1 - alpha) * lastPt.x,
              y: alpha * rawDrawPt.y + (1 - alpha) * lastPt.y
            };
          }

          // Apply full map scaling to the pen tip cursor coordinates for precise physical alignment
          const mappedDrawPt = mapPointToCanvas(drawPt, lastStateRef.current.canvasScale, lastStateRef.current.canvasOffset, width, height);

          // Draw a soft brush hover guide circle when NOT pinching to aid line preparation
          if (!isPinching && lastStateRef.current.activeTool === 'pen') {
            ctx.save();
            ctx.strokeStyle = 'rgba(255, 255, 255, 0.25)';
            ctx.setLineDash([2, 3]);
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.arc(mappedDrawPt.x, mappedDrawPt.y, (lastStateRef.current.activeSize * lastStateRef.current.canvasScale) / 2 + 4, 0, Math.PI * 2);
            ctx.stroke();
            ctx.restore();
          }

          // Draw active pinch feedback ring at the pen tip with exact thickness match
          if (isPinching) {
            ctx.save();
            ctx.strokeStyle = '#f59e0b';
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.arc(mappedDrawPt.x, mappedDrawPt.y, (lastStateRef.current.activeSize * lastStateRef.current.canvasScale) / 2 + 5, 0, Math.PI * 2);
            ctx.stroke();

            // Inner core solid point
            ctx.fillStyle = lastStateRef.current.activeColor;
            ctx.beginPath();
            ctx.arc(mappedDrawPt.x, mappedDrawPt.y, 3, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
          }

          // Process Painting/Writing ONLY if UI panel is closed and we are NOT in zoom-scale modes
          if (!lastStateRef.current.isUIPanelOpen && !lastStateRef.current.isZooming) {
            if (isPinching) {
              if (!currentStrokeRef.current) {
                // Instantiate new write stroke starting at the initial finger position
                currentStrokeRef.current = {
                  id: `stroke-${now}-${Math.random()}`,
                  points: [rawDrawPt],
                  color: lastStateRef.current.activeColor,
                  size: lastStateRef.current.activeSize,
                  isEraser: lastStateRef.current.activeTool === 'eraser',
                };
                setDebugMessage('开始书写中...');
              } else {
                // Smoothly append coordinates
                currentStrokeRef.current.points.push(drawPt);
              }
            } else {
              // Not pinching, safely terminate stroke path if exists
              if (currentStrokeRef.current) {
                strokesRef.current.push(currentStrokeRef.current);
                currentStrokeRef.current = null;
                setDebugMessage('书写完成，字已停留在屏幕上');
              }
            }
          }

          // Process Floating UI selection cursor if panel is actively open
          if (lastStateRef.current.isUIPanelOpen) {
            indexCursorVisible = true;
            targetCursorPos = { x: indexTip.x * width, y: indexTip.y * height };
          }
        });
      } else {
        // No hand is detected, release paint stroke paths safely
        if (currentStrokeRef.current) {
          strokesRef.current.push(currentStrokeRef.current);
          currentStrokeRef.current = null;
          setDebugMessage('无手势检测。字已保留。');
        }
      }

      // Handle dual-hand zoom scaling (GESTURE 3)
      if (leftHandIndex && rightHandIndex && !lastStateRef.current.isUIPanelOpen) {
        // Calculate mid distance
        const dx = leftHandIndex.x - rightHandIndex.x;
        const dy = leftHandIndex.y - rightHandIndex.y;
        const currentZoomDistance = Math.sqrt(dx * dx + dy * dy);

        if (!lastStateRef.current.isZooming) {
          // Initialize scale state
          lastStateRef.current.isZooming = true;
          lastStateRef.current.initialZoomDistance = currentZoomDistance;
          lastStateRef.current.initialZoomScale = lastStateRef.current.canvasScale;
          setIsScalingState(true);
          setDebugMessage('检测到两只手：拉伸放大，捏合缩小');
        } else {
          // Compute scale updates
          const scaleDelta = currentZoomDistance / lastStateRef.current.initialZoomDistance;
          let targetScale = lastStateRef.current.initialZoomScale * scaleDelta;
          
          // Clamp zoom level cleanly
          targetScale = Math.max(0.2, Math.min(5.0, targetScale));
          setCanvasScale(targetScale);
        }

        // Draw HUD lines connecting both hands with interactive scale labels
        ctx.save();
        ctx.strokeStyle = '#a855f7';
        ctx.lineWidth = 3;
        ctx.setLineDash([6, 6]);
        ctx.beginPath();
        ctx.moveTo(leftHandIndex.x * width, leftHandIndex.y * height);
        ctx.lineTo(rightHandIndex.x * width, rightHandIndex.y * height);
        ctx.stroke();

        // Target midpoint
        const midX = ((leftHandIndex.x + rightHandIndex.x) / 2) * width;
        const midY = ((leftHandIndex.y + rightHandIndex.y) / 2) * height;
        
        ctx.fillStyle = '#a855f7';
        ctx.beginPath();
        ctx.arc(midX, midY, 6, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 12px monospace';
        ctx.shadowColor = 'rgba(0,0,0,0.8)';
        ctx.shadowBlur = 4;
        ctx.fillText(`ZOOM: ${Math.round(lastStateRef.current.canvasScale * 100)}%`, midX + 10, midY - 10);
        ctx.restore();
      } else {
        if (lastStateRef.current.isZooming) {
          lastStateRef.current.isZooming = false;
          setIsScalingState(false);
          setDebugMessage('缩放结束，比例锁定');
        }
      }

      // Handle Snowflake Dissipation trigger (食指和中指同时打开)
      if (anyDissipateDetectedInFrame && !lastStateRef.current.isUIPanelOpen && lastStateRef.current.dissipateDetectionCooldown <= 0) {
        if (strokesRef.current.length > 0) {
          playDissipateSound();
          setDebugMessage('❄️ 融雪中！所写的字正在消散...');
          
          // Dissolve all points to beautiful floating particles!
          const newParticles: SnowParticle[] = [];
          strokesRef.current.forEach((stroke) => {
            stroke.points.forEach((pt, idx) => {
              // Sample points (e.g., 1 for every 3 points to preserve frame rate beautifully)
              if (idx % 2 !== 0) return;
              
              // Get actual position on canvas
              const screenPos = mapPointToCanvas(pt, lastStateRef.current.canvasScale, lastStateRef.current.canvasOffset, width, height);
              
              newParticles.push({
                id: `snow-${Date.now()}-${Math.random()}`,
                x: screenPos.x,
                y: screenPos.y,
                vx: (Math.random() - 0.5) * 1.5, // gentle scatter velocity
                vy: Math.random() * 1.5 + 0.8,    // fall velocity
                alpha: 1.0,
                color: stroke.isEraser ? '#ffffff' : stroke.color,
                size: Math.max(2, Math.min(6, stroke.size / 3)),
                swaySpeed: Math.random() * 0.05 + 0.02,
                swayAmp: Math.random() * 2 + 0.5,
                swayOffset: Math.random() * Math.PI * 2
              });
            });
          });

          // Concat and limit particles safely to prevent rendering pipeline delays
          snowParticlesRef.current = [...snowParticlesRef.current, ...newParticles].slice(-400);
          strokesRef.current = []; // Clear canvas writing
          lastStateRef.current.dissipateDetectionCooldown = 1.5; // Cooldown of 1.5 seconds
        }
      }

      // Handle Floating UI Panel Toggle with stable Open Palm Hold (0.5s)
      if (anyPalmDetectedInFrame) {
        if (lastStateRef.current.palmDetectionCooldown <= 0) {
          lastStateRef.current.palmHoldTimer += deltaTime;
          const requiredTime = 0.5; // 0.5 seconds hold
          
          if (lastStateRef.current.palmHoldTimer >= requiredTime) {
            const nextState = !lastStateRef.current.isUIPanelOpen;
            setIsUIPanelOpen(nextState);
            playToggleSound(nextState);
            
            if (nextState) {
              setDebugMessage('面板已打开，用食指悬停选择，再次张开手掌 0.5秒 可关闭');
            } else {
              setDebugMessage('面板已关闭，在屏幕上进行写字');
            }
            
            lastStateRef.current.palmDetectionCooldown = 1.5; // Cooldown after successful toggle
            lastStateRef.current.palmHoldTimer = 0;
          } else {
            // Provide continuous interactive tracking status
            const progress = Math.min(100, Math.round((lastStateRef.current.palmHoldTimer / requiredTime) * 100));
            setDebugMessage(`${lastStateRef.current.isUIPanelOpen ? '正在关闭控制面板' : '正在弹出控制面板'}: ${progress}% ... 请保持手掌张开`);
          }
        }
      } else {
        lastStateRef.current.palmHoldTimer = 0;
      }

      // Process Air Selector interaction inside UI when open
      if (indexCursorVisible) {
        // Map pointer cursor coordinates in canvas space
        setFingertipCursor({ x: targetCursorPos.x, y: targetCursorPos.y, visible: true });
        
        // Map index fingertip to true viewport client coordinates using bounding rect for 100% accurate element hit detection!
        const rect = canvas.getBoundingClientRect();
        const clientX = rect.left + (targetCursorPos.x / width) * rect.width;
        const clientY = rect.top + (targetCursorPos.y / height) * rect.height;
        
        // Hit test element under index finger cursor using precise viewport coordinates!
        const hitElement = document.elementFromPoint(clientX, clientY);
        let gestureItemId = null;

        if (hitElement) {
          // Traverses up to find data-gesture-item target elements
          const btn = hitElement.closest('[data-gesture-item]');
          if (btn) {
            gestureItemId = btn.getAttribute('data-gesture-item');
          }
        }

        if (gestureItemId) {
          if (gestureItemId === lastStateRef.current.hoveredElementId) {
            // Finger continues hovering on the same button, increase progress (snappy 0.55-second selection delay)
            const newProgress = lastStateRef.current.hoverProgress + (deltaTime / 0.55);
            
            if (newProgress >= 1.0) {
              // TRIGGER SELECTION ACTIONS!
              triggerButtonAction(gestureItemId);
              playSelectSound();
              setHoverProgress(0);
              setHoveredElementId(null);
            } else {
              setHoverProgress(newProgress);
              // play quick rhythmic sound ticks as progress increases
              if (Math.floor(newProgress * 10) > Math.floor(lastStateRef.current.hoverProgress * 10)) {
                playHoverTick();
              }
            }
          } else {
            // Target switched, reset progress
            setHoveredElementId(gestureItemId);
            setHoverProgress(0.05);
            playHoverTick();
          }
        } else {
          // Pointing outside any active elements
          setHoveredElementId(null);
          setHoverProgress(0);
        }

        // Draw index fingertip overlay (glowing floating ring)
        ctx.save();
        ctx.shadowBlur = 10;
        ctx.shadowColor = '#10b981';
        ctx.fillStyle = '#10b981';
        ctx.beginPath();
        ctx.arc(targetCursorPos.x, targetCursorPos.y, 10, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      } else {
        setHoveredElementId(null);
        setHoverProgress(0);
      }

      animationFrameId = requestAnimationFrame(runDetection);
    };

    if (cameraActive) {
      animationFrameId = requestAnimationFrame(runDetection);
    }

    return () => {
      cancelAnimationFrame(animationFrameId);
      if (activeStream) {
        activeStream.getTracks().forEach(track => track.stop());
      }
      if (handLandmarker) {
        handLandmarker.close();
      }
    };
  }, [cameraActive]);

  // Handle Menu Actions Triggered by Air Cursor Hover
  const triggerButtonAction = (id: string) => {
    if (id === 'tool-pen') {
      setActiveTool('pen');
      setDebugMessage('已切换为写字笔');
    } else if (id === 'tool-eraser') {
      setActiveTool('eraser');
      setDebugMessage('已切换为橡皮擦');
    } else if (id.startsWith('color-')) {
      const colorVal = id.replace('color-', '');
      setActiveColor(colorVal);
      setActiveTool('pen'); // auto reset tool to pen!
      setDebugMessage(`已切换画笔颜色为: ${colorVal}`);
    } else if (id.startsWith('size-')) {
      const sizeVal = parseInt(id.replace('size-', ''));
      setActiveSize(sizeVal);
      setDebugMessage(`已更改画笔大小为: ${sizeVal}px`);
    }
  };

  // Generate self-contained HTML file content for download
  const downloadSingleHTML = () => {
    const singleHTMLContent = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Air Gesture Paint - 隔空涂鸦写字系统</title>
    <!-- Tailwind CSS -->
    <script src="https://cdn.tailwindcss.com"></script>
    <!-- Lucide Icons -->
    <script src="https://unpkg.com/lucide@latest"></script>
    <style>
        @import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap');
        body { font-family: 'Inter', sans-serif; overflow: hidden; }
        .backdrop-blur-xl { backdrop-filter: blur(24px); -webkit-backdrop-filter: blur(24px); }
        @keyframes fadeIn { from { opacity: 0; transform: translate(-50%, -45%); } to { opacity: 1; transform: translate(-50%, -50%); } }
        .animate-fade-in { animation: fadeIn 0.3s cubic-bezier(0.16, 1, 0.3, 1) forwards; }
    </style>
</head>
<body class="bg-slate-950 text-slate-100 flex flex-col justify-between h-screen w-screen overflow-hidden">

    <!-- Top header HUD bar -->
    <header class="w-full flex justify-between items-center p-4 md:p-6 bg-gradient-to-b from-slate-950/80 to-transparent absolute top-0 left-0 z-10">
        <div class="flex items-center gap-3">
            <div class="p-2 bg-emerald-500/10 border border-emerald-500/30 rounded-xl">
                <i data-lucide="sparkles" class="w-5 h-5 text-emerald-400"></i>
            </div>
            <div>
                <h1 class="font-bold text-sm md:text-base leading-none tracking-tight">Air Gesture Paint</h1>
                <p class="text-[10px] md:text-xs text-slate-400 mt-1">隔空手势涂鸦与融雪特效系统</p>
            </div>
        </div>
        <div class="flex items-center gap-2">
            <button onclick="handleUndo()" class="p-2 bg-slate-800/60 hover:bg-slate-800 border border-slate-700/50 rounded-xl transition-all cursor-pointer flex gap-1 items-center text-xs">
                <i data-lucide="undo" class="w-3.5 h-3.5"></i> 撤销
            </button>
            <button onclick="handleClearAll()" class="p-2 bg-red-500/10 hover:bg-red-500/20 text-red-400 border border-red-500/25 rounded-xl transition-all cursor-pointer flex gap-1 items-center text-xs">
                <i data-lucide="trash-2" class="w-3.5 h-3.5"></i> 清空
            </button>
        </div>
    </header>

    <!-- Error/Loading indicator -->
    <div id="loading-overlay" class="absolute inset-0 bg-slate-950 flex flex-col justify-center items-center z-50 transition-all duration-300">
        <i data-lucide="loader-2" class="w-12 h-12 text-emerald-400 animate-spin mb-4"></i>
        <h3 class="text-lg font-medium text-slate-100 mb-1" id="loading-title">加载 MediaPipe 视觉引擎</h3>
        <p class="text-xs text-slate-400" id="loading-subtitle">请稍等，正在拉取 CDN 科学计算库并激活相机...</p>
    </div>

    <!-- Hidden native video element -->
    <video id="webcam" autoplay playsinline muted style="display:none;"></video>

    <!-- Main dynamic draw canvas -->
    <canvas id="paint-canvas" class="w-full h-full block bg-slate-950"></canvas>

    <!-- Floating UI air menu dialog -->
    <div id="floating-ui-panel" class="hidden absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 bg-slate-900/90 backdrop-blur-xl border border-slate-700/60 rounded-3xl p-5 shadow-2xl w-[90%] max-w-sm text-white select-none z-45">
        <div class="text-center mb-4 border-b border-slate-800/50 pb-3">
            <h2 class="text-md font-bold tracking-tight bg-gradient-to-r from-emerald-400 to-indigo-400 bg-clip-text text-transparent flex justify-center items-center gap-1.5">
                <i data-lucide="sparkles" class="w-4 h-4 text-emerald-400 animate-pulse"></i>
                隔空控制面板
            </h2>
            <p class="text-[10px] text-slate-400 mt-0.5">食指悬停 0.55秒 选择。大张手掌 0.5秒 可关闭此面板。</p>
        </div>

        <div class="flex flex-col gap-4">
            <!-- Tool Row -->
            <div class="flex flex-col gap-1.5">
                <span class="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">选择工具 / Tool</span>
                <div class="grid grid-cols-2 gap-2">
                    <button id="tool-pen" data-gesture-item="tool-pen" onclick="setTool('pen')" class="flex items-center justify-center gap-2 py-2 rounded-xl border transition-all">
                        <i data-lucide="pen-tool" class="w-3.5 h-3.5"></i>
                        <span class="text-xs font-semibold">写字笔 (Pen)</span>
                    </button>
                    <button id="tool-eraser" data-gesture-item="tool-eraser" onclick="setTool('eraser')" class="flex items-center justify-center gap-2 py-2 rounded-xl border transition-all">
                        <i data-lucide="eraser" class="w-3.5 h-3.5"></i>
                        <span class="text-xs font-semibold">橡皮擦 (Eraser)</span>
                    </button>
                </div>
            </div>

            <!-- Color Row -->
            <div class="flex flex-col gap-2">
                <span class="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">选择颜色 / Color</span>
                <div class="flex items-center justify-between px-1" id="color-grid"></div>
            </div>

            <!-- Thickness Row -->
            <div class="flex flex-col gap-1.5 pt-1 border-t border-slate-800/50">
                <span class="text-[11px] font-semibold text-slate-400 uppercase tracking-wider mb-1">笔和橡皮大小 / Size</span>
                <div class="grid grid-cols-4 gap-2" id="size-grid"></div>
            </div>
        </div>

        <!-- Progress ring overlay -->
        <div id="hover-hud" class="hidden absolute -bottom-16 left-1/2 -translate-x-1/2 bg-slate-800/95 border border-slate-700 font-mono text-xs py-1 px-3 rounded-full flex items-center gap-2 shadow-lg">
            <svg class="w-5 h-5 -rotate-90">
                <circle cx="10" cy="10" r="8" class="stroke-slate-600 fill-none" stroke-width="2"></circle>
                <circle id="hud-ring" cx="10" cy="10" r="8" class="stroke-emerald-400 fill-none" stroke-width="2" stroke-dasharray="50.25" stroke-dashoffset="50.25"></circle>
            </svg>
            <span id="hud-text">锁定中... 0%</span>
        </div>
    </div>

    <!-- Debug message feedback bar on bottom margins -->
    <footer class="w-full p-4 bg-gradient-to-t from-slate-950/80 to-transparent absolute bottom-0 left-0 z-10 pointer-events-none flex flex-col md:flex-row justify-between items-center gap-2">
        <div class="bg-indigo-950/45 backdrop-blur-md border border-indigo-505/20 px-4 py-2 rounded-full flex items-center gap-2 shadow-lg">
            <span class="w-2.5 h-2.5 bg-emerald-400 rounded-full animate-ping flex-shrink-0"></span>
            <span class="text-xs font-semibold tracking-wide text-indigo-300" id="status-hud">就绪，请伸出右手掌打开面板</span>
        </div>
        <div class="text-[10px] md:text-xs text-slate-400 bg-slate-900/40 border border-slate-800/20 px-3 py-1.5 rounded-full">
            手势指引: <span class="text-amber-400">大张五指</span> 弹出/退出面板 | <span class="text-emerald-400">食拇捏合</span> 写字 | <span class="text-indigo-400">双指(食中)齐放</span> 融雪消逝 | <span class="text-fuchsia-400">双手食指</span> 距离拉伸缩放
        </div>
    </footer>

    <!-- import MediaPipe packages from jsdelivr CDN -->
    <script type="module">
        import { FilesetResolver, HandLandmarker } from "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.8/wasm/vision_bundle.js";

        // Constants and structures
        let handLandmarker;
        const video = document.getElementById('webcam');
        const canvas = document.getElementById('paint-canvas');
        const ctx = canvas.getContext('2d');
        const statusHud = document.getElementById('status-hud');

        // States
        let strokes = [];
        let currentStroke = null;
        let snowParticles = [];
        let isUIPanelOpen = false;
        let activeTool = 'pen';
        let activeColor = '#ef4444';
        let activeSize = 12;

        let canvasScale = 1.0;
        let isZooming = false;
        let initialZoomDistance = 0;
        let initialZoomScale = 1.0;

        let hoveredElementId = null;
        let hoverProgress = 0;
        let palmCooldown = 0;
        let dissipateCooldown = 0;
        let lastFrameTime = Date.now();
        let isPinchingState = false;
        let palmHoldTimerValue = 0;

        const COLORS = [
          { value: '#ef4444', label: '红色' },
          { value: '#3b82f6', label: '蓝色' },
          { value: '#10b981', label: '绿色' },
          { value: '#f59e0b', label: '黄色' },
          { value: '#8b5cf6', label: '紫色' },
          { value: '#ffffff', label: '白色' }
        ];

        const SIZES = [
          { value: 4, label: '小/Thin' },
          { value: 12, label: '中/Med' },
          { value: 24, label: '大/Thick' },
          { value: 48, label: '粗/Huge' }
        ];

        // Synthesizer context
        let audioCtx;
        function getAudioContext() {
            if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
            if (audioCtx.state === "suspended") audioCtx.resume();
            return audioCtx;
        }

        function playHoverTick() {
            const ctx = getAudioContext(); if (!ctx) return;
            const osc = ctx.createOscillator(); const gain = ctx.createGain();
            osc.frequency.setValueAtTime(600, ctx.currentTime);
            gain.gain.setValueAtTime(0.01, ctx.currentTime);
            gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.05);
            osc.connect(gain); gain.connect(ctx.destination);
            osc.start(); osc.stop(ctx.currentTime + 0.05);
        }

        function playSelectSound() {
            const ctx = getAudioContext(); if (!ctx) return;
            const osc = ctx.createOscillator(); const gain = ctx.createGain();
            osc.frequency.setValueAtTime(523.25, ctx.currentTime);
            osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.1);
            gain.gain.setValueAtTime(0.08, ctx.currentTime);
            gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.25);
            osc.connect(gain); gain.connect(ctx.destination);
            osc.start(); osc.stop(ctx.currentTime + 0.25);
        }

        function playToggleSound(isOpen) {
            const ctx = getAudioContext(); if (!ctx) return;
            const osc = ctx.createOscillator(); const gain = ctx.createGain();
            osc.frequency.setValueAtTime(isOpen ? 261.63 : 523.25, ctx.currentTime);
            osc.frequency.exponentialRampToValueAtTime(isOpen ? 523.25 : 261.63, ctx.currentTime + 0.15);
            gain.gain.setValueAtTime(0.05, ctx.currentTime);
            gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.2);
            osc.connect(gain); gain.connect(ctx.destination);
            osc.start(); osc.stop(ctx.currentTime + 0.2);
        }

        function playDissipateSound() {
            const ctx = getAudioContext(); if (!ctx) return;
            [523.25, 659.25, 783.99, 1046.50].forEach((freq, index) => {
                const osc = ctx.createOscillator(); const gain = ctx.createGain();
                osc.frequency.setValueAtTime(freq, ctx.currentTime + index * 0.04);
                gain.gain.setValueAtTime(0.03, ctx.currentTime);
                gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.2);
                osc.connect(gain); gain.connect(ctx.destination);
                osc.start(ctx.currentTime + index * 0.04); osc.stop(ctx.currentTime + index * 0.04 + 0.2);
            });
        }

        // Initialize HUD setups
        window.setTool = (tool) => { activeTool = tool; updateUIPanelDOM(); statusHud.innerText = tool === 'pen' ? '已定工具：写字笔' : '已定工具：橡皮擦'; }
        window.setColor = (col) => { activeColor = col; activeTool = 'pen'; updateUIPanelDOM(); statusHud.innerText = '已变画笔颜色'; }
        window.setSize = (sz) => { activeSize = sz; updateUIPanelDOM(); statusHud.innerText = '已改笔画大小: ' + sz + 'px'; }
        window.handleUndo = () => { strokes.pop(); statusHud.innerText = '已撤销上一步书写'; }
        window.handleClearAll = () => { strokes = []; snowParticles = []; canvasScale = 1.0; statusHud.innerText = '画布已完全清空'; }

        // Trigger Air Cursor Menu Action
        function triggerAirAction(id) {
            if (id === 'tool-pen') setTool('pen');
            else if (id === 'tool-eraser') setTool('eraser');
            else if (id.startsWith('color-')) setColor(id.replace('color-', ''));
            else if (id.startsWith('size-')) setSize(parseInt(id.replace('size-', '')));
            playSelectSound();
        }

        function updateUIPanelDOM() {
            // Colors Grids Rendering
            const colorGrid = document.getElementById('color-grid');
            colorGrid.innerHTML = COLORS.map(c => \`
                <button id="color-\${c.value}" data-gesture-item="color-\${c.value}" onclick="setColor('\${c.value}')" class="w-9 h-9 rounded-full border-2 flex items-center justify-center transition-all \${activeColor === c.value && activeTool === 'pen' ? 'border-white scale-110 shadow-md' : 'border-transparent bg-slate-800/60 hover:border-slate-500'}" style="background-color: \${c.value}">
                    \${activeColor === c.value && activeTool === 'pen' ? \`<span class="w-2 h-2 rounded-full" style="background-color: \${c.value === '#ffffff' ? '#0f172a' : '#ffffff'}"></span>\` : ''}
                </button>
            \`).join('');

            // Sizes Grids
            const sizeGrid = document.getElementById('size-grid');
            sizeGrid.innerHTML = SIZES.map(s => {
                const isSelected = activeSize === s.value;
                return \`
                    <button id="size-\${s.value}" data-gesture-item="size-\${s.value}" onclick="setSize(\${s.value})" class="flex items-center justify-center gap-1.5 py-1.5 rounded-lg border transition-all \${isSelected ? 'bg-indigo-500/20 border-indigo-500 text-indigo-300' : 'bg-slate-800/50 border-slate-700/30 hover:bg-slate-800 text-slate-400'}">
                        <div class="rounded-full flex-shrink-0" style="width: \${Math.min(10, Math.max(3, s.value / 2.5))}px; height: \${Math.min(10, Math.max(3, s.value / 2.5))}px; background-color: \${activeTool === 'pen' ? activeColor : '#ef4444'}"></div>
                        <span class="text-[10px] font-semibold">\${s.label.split('/')[0]}</span>
                    </button>
                \`;
            }).join('');

            // Tools Selection style
            document.getElementById('tool-pen').className = \`flex items-center justify-center gap-2 py-2 rounded-xl border transition-all \` + 
                (activeTool === 'pen' ? 'bg-emerald-500/20 border-emerald-500 text-emerald-300 shadow-md' : 'bg-slate-800/50 border-slate-700/30 hover:bg-slate-800 text-slate-300');
            document.getElementById('tool-eraser').className = \`flex items-center justify-center gap-2 py-2 rounded-xl border transition-all \` + 
                (activeTool === 'eraser' ? 'bg-emerald-500/20 border-emerald-500 text-emerald-300 shadow-md' : 'bg-slate-800/50 border-slate-700/30 hover:bg-slate-800 text-slate-300');
        }

        // Run engines
        async function run() {
            try {
                const vision = await FilesetResolver.forVisionTasks("https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.8/wasm");
                handLandmarker = await HandLandmarker.createFromOptions(vision, {
                    baseOptions: {
                        modelAssetPath: "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task",
                        delegate: "GPU"
                    },
                    runningMode: "VIDEO",
                    numHands: 2
                });

                const stream = await navigator.mediaDevices.getUserMedia({ video: { width: 1280, height: 720 }, audio: false });
                video.srcObject = stream;
                video.onloadedmetadata = () => {
                    video.play();
                    document.getElementById('loading-overlay').style.display = 'none';
                    updateUIPanelDOM();
                    requestAnimationFrame(tick);
                };
            } catch (err) {
                console.error(err);
                document.getElementById('loading-title').innerText = "启动相机或视觉引擎失败";
                document.getElementById('loading-subtitle').innerText = "请检查浏览器摄像头权限是否已授。";
                document.getElementById('loading-overlay').querySelector('.animate-spin').style.display = 'none';
            }
        }

        function mapPoint(pt, w, h) {
            return {
                x: (pt.x * w - w / 2) * canvasScale + w / 2,
                y: (pt.y * h - h / 2) * canvasScale + h / 2
            };
        }

        function getDistance(a, b) {
            return Math.sqrt(Math.pow(a.x - b.x, 2) + Math.pow(a.y - b.y, 2));
        }

        function tick() {
            if (canvas.width !== canvas.clientWidth || canvas.height !== canvas.clientHeight) {
                canvas.width = canvas.clientWidth;
                canvas.height = canvas.clientHeight;
            }

            const w = canvas.width;
            const h = canvas.height;
            const now = Date.now();
            const dt = (now - lastFrameTime) / 1000;
            lastFrameTime = now;

            if (palmCooldown > 0) palmCooldown -= dt;
            if (dissipateCooldown > 0) dissipateCooldown -= dt;

            let result = handLandmarker.detectForVideo(video, now);

            // Draw webcam frame mirrored
            ctx.save();
            ctx.scale(-1, 1);
            ctx.drawImage(video, -w, 0, w, h);
            ctx.restore();

            // Dark styling mask
            ctx.fillStyle = "rgba(15, 23, 42, 0.45)";
            ctx.fillRect(0, 0, w, h);

            // Render strokes
            strokes.forEach(s => {
                if (s.points.length < 2) return;
                ctx.beginPath();
                ctx.strokeStyle = s.color;
                ctx.lineWidth = s.size * canvasScale;
                ctx.lineCap = 'round';
                ctx.lineJoin = 'round';
                if (s.isEraser) {
                    ctx.globalCompositeOperation = 'destination-out';
                }
                const first = mapPoint(s.points[0], w, h);
                ctx.moveTo(first.x, first.y);
                for (let i = 1; i < s.points.length; i++) {
                    const mapped = mapPoint(s.points[i], w, h);
                    ctx.lineTo(mapped.x, mapped.y);
                }
                ctx.stroke();
                ctx.globalCompositeOperation = 'source-over';
            });

            // Render current drawing trace
            if (currentStroke && currentStroke.points.length > 1) {
                ctx.beginPath();
                ctx.strokeStyle = currentStroke.color;
                ctx.lineWidth = currentStroke.size * canvasScale;
                ctx.lineCap = 'round';
                ctx.lineJoin = 'round';
                if (currentStroke.isEraser) ctx.globalCompositeOperation = 'destination-out';
                
                const first = mapPoint(currentStroke.points[0], w, h);
                ctx.moveTo(first.x, first.y);
                currentStroke.points.forEach((p, idx) => {
                    if (idx === 0) return;
                    const mp = mapPoint(p, w, h);
                    ctx.lineTo(mp.x, mp.y);
                });
                ctx.stroke();
                ctx.globalCompositeOperation = 'source-over';
            }

            // Snow animations
            const aliveSnow = [];
            snowParticles.forEach(p => {
                p.y += p.vy;
                p.x += Math.sin(p.sway) * p.amp;
                p.sway += p.speed;
                p.alpha -= 0.007;
                if (p.alpha > 0 && p.y < h) {
                    ctx.save();
                    ctx.globalAlpha = p.alpha;
                    ctx.fillStyle = p.color;
                    ctx.beginPath();
                    ctx.arc(p.x, p.y, p.size, 0, Math.PI*2);
                    ctx.fill();
                    ctx.restore();
                    aliveSnow.push(p);
                }
            });
            snowParticles = aliveSnow;

            // Detect Gestures
            let palmDetected = false;
            let scissorsDetected = false;
            let activeIndexPos = null;
            let leftIdx = null, rightIdx = null;

            if (result && result.landmarks && result.landmarks.length > 0) {
                result.landmarks.forEach((landmarks, idx) => {
                    const handType = result.handednesses[idx][0].categoryName;
                    const list = landmarks.map(lm => ({ x: 1 - lm.x, y: lm.y, z: lm.z })); // mirror coordinates

                    // knuckles indicators
                    const wrist = list[0];
                    const thumb = list[4];
                    const indexTip = list[8];
                    const indexPip = list[6];
                    const middleTip = list[12];
                    const middlePip = list[10];
                    const ringTip = list[16];
                    const ringPip = list[14];
                    const pinkyTip = list[20];
                    const pinkyPip = list[18];

                    // Compute extended fingers in stable 2D distance
                    const indexExtended = getDistance(wrist, indexTip) > getDistance(wrist, indexPip) * 1.05;
                    const middleExtended = getDistance(wrist, middleTip) > getDistance(wrist, middlePip) * 1.05;
                    const ringExtended = getDistance(wrist, ringTip) > getDistance(wrist, ringPip) * 1.05;
                    const pinkyExtended = getDistance(wrist, pinkyTip) > getDistance(wrist, pinkyPip) * 1.05;
                    const thumbExtended = getDistance(wrist, thumb) > getDistance(wrist, list[2]) * 1.05;

                    if (indexExtended && middleExtended && ringExtended && pinkyExtended && thumbExtended) palmDetected = true;
                    if (indexExtended && middleExtended && !ringExtended && !pinkyExtended) scissorsDetected = true;

                    // Save Index tips for dual-hand zoom computing only if in zoom gesture (index extended, others folded)
                    const zoomPosture = indexExtended && !middleExtended && !ringExtended && !pinkyExtended;
                    if (zoomPosture) {
                        if (handType === 'Left') leftIdx = indexTip; else rightIdx = indexTip;
                    }

                    // Draw skeleton line beautifully
                    ctx.strokeStyle = handType === 'Left' ? 'rgba(52, 211, 153, 0.45)' : 'rgba(129, 140, 248, 0.45)';
                    ctx.lineWidth = 1.5;
                    
                    const connect = (indices) => {
                        ctx.beginPath();
                        ctx.moveTo(list[indices[0]].x * w, list[indices[0]].y * h);
                        for (let i = 1; i < indices.length; i++) {
                            ctx.lineTo(list[indices[i]].x * w, list[indices[i]].y * h);
                        }
                        ctx.stroke();
                    };
                    connect([0, 1, 2, 3, 4]);     // Thumb
                    connect([0, 5, 6, 7, 8]);     // Index
                    connect([0, 9, 10, 11, 12]);  // Middle
                    connect([0, 13, 14, 15, 16]); // Ring
                    connect([0, 17, 18, 19, 20]); // Pinky
                    connect([5, 9, 13, 17, 0]);   // Palm connections

                    // Draw joint dots
                    list.forEach(pt => {
                        ctx.fillStyle = handType === 'Left' ? '#34d399' : '#818cf8';
                        ctx.beginPath();
                        ctx.arc(pt.x * w, pt.y * h, 2, 0, Math.PI * 2);
                        ctx.fill();
                    });

                    // Pinch (write) action with tightened Schmitt Trigger thresholds for realistic calligraphy trigger!
                    const pinchVal = getDistance(indexTip, thumb);
                    const handScaleVal = getDistance(wrist, list[9]) || 0.15;
                    const pinchRatioVal = pinchVal / handScaleVal;
                    
                    let isPinching = false;
                    if (isPinchingState) {
                        isPinching = pinchRatioVal < 0.23;
                    } else {
                        isPinching = pinchRatioVal < 0.155;
                    }
                    isPinchingState = isPinching;

                    // Use midpoint between index tip and thumb tip as the direct calligraphy guide pointer (highly accurate)
                    const rawPinchPt = { 
                        x: (indexTip.x + thumb.x) / 2, 
                        y: (indexTip.y + thumb.y) / 2 
                    };
                    let pinchPt = { ...rawPinchPt };

                    if (isPinching && currentStroke && currentStroke.points.length > 0) {
                        const lastPt = currentStroke.points[currentStroke.points.length - 1];
                        const alpha = 0.42;
                        pinchPt = {
                            x: alpha * rawPinchPt.x + (1 - alpha) * lastPt.x,
                            y: alpha * rawPinchPt.y + (1 - alpha) * lastPt.y
                        };
                    }

                    // Map current brush point details using mapPoint for perfect feedback alignment
                    const mappedPinchPt = mapPoint(pinchPt, w, h);

                    // Draw soft brush hover guide circle when NOT pinching
                    if (!isPinching && activeTool === 'pen') {
                        ctx.save();
                        ctx.strokeStyle = 'rgba(255, 255, 255, 0.25)';
                        ctx.setLineDash([2, 3]);
                        ctx.lineWidth = 1;
                        ctx.beginPath();
                        ctx.arc(mappedPinchPt.x, mappedPinchPt.y, (activeSize * canvasScale) / 2 + 4, 0, Math.PI * 2);
                        ctx.stroke();
                        ctx.restore();
                    }

                    // Draw active pinch feedback ring centered at the stabilized draw pointer
                    if (isPinching) {
                        ctx.save();
                        ctx.strokeStyle = '#f59e0b';
                        ctx.lineWidth = 2;
                        ctx.beginPath();
                        ctx.arc(mappedPinchPt.x, mappedPinchPt.y, (activeSize * canvasScale) / 2 + 5, 0, Math.PI * 2);
                        ctx.stroke();

                        // Inner core solid point
                        ctx.fillStyle = activeColor;
                        ctx.beginPath();
                        ctx.arc(mappedPinchPt.x, mappedPinchPt.y, 3, 0, Math.PI * 2);
                        ctx.fill();
                        ctx.restore();
                    }

                    if (!isUIPanelOpen && !isZooming) {
                        if (isPinching) {
                            if (!currentStroke) {
                                currentStroke = { points: [rawPinchPt], color: activeColor, size: activeSize, isEraser: activeTool === 'eraser' };
                                statusHud.innerText = "书写中...";
                            } else {
                                currentStroke.points.push(pinchPt);
                            }
                        } else {
                            if (currentStroke) {
                                strokes.push(currentStroke);
                                currentStroke = null;
                                statusHud.innerText = "已书写，浮于空中";
                            }
                        }
                    }

                    if (isUIPanelOpen) {
                        activeIndexPos = { x: indexTip.x * w, y: indexTip.y * h };
                    }
                });
            } else {
                if (currentStroke) {
                    strokes.push(currentStroke);
                    currentStroke = null;
                }
            }

            // Dual hand scaling
            if (leftIdx && rightIdx && !isUIPanelOpen) {
                const dist = getDistance(leftIdx, rightIdx);
                if (!isZooming) {
                    isZooming = true;
                    initialZoomDistance = dist;
                    initialZoomScale = canvasScale;
                    statusHud.innerText = "双手放大缩小画布...";
                } else {
                    const ratio = dist / initialZoomDistance;
                    canvasScale = Math.max(0.2, Math.min(5.0, initialZoomScale * ratio));
                }

                // Connect
                ctx.save();
                ctx.strokeStyle = '#a855f7';
                ctx.setLineDash([5, 5]);
                ctx.beginPath();
                ctx.moveTo(leftIdx.x * w, leftIdx.y * h);
                ctx.lineTo(rightIdx.x * w, rightIdx.y * h);
                ctx.stroke();

                ctx.fillStyle = '#ffffff';
                ctx.font = 'bold 12px monospace';
                ctx.fillText('SCALE: ' + Math.round(canvasScale*100) + '%', (leftIdx.x + rightIdx.x)*w/2 + 10, (leftIdx.y + rightIdx.y)*h/2 - 10);
                ctx.restore();
            } else {
                if (isZooming) {
                    isZooming = false;
                    statusHud.innerText = "缩放锁定: " + Math.round(canvasScale * 100) + "%";
                }
            }

            // Trigger snow melting (食中指齐开)
            if (scissorsDetected && !isUIPanelOpen && dissipateCooldown <= 0) {
                if (strokes.length > 0) {
                    playDissipateSound();
                    statusHud.innerText = "融雪消逝中...";
                    strokes.forEach(s => {
                        s.points.forEach((p, idx) => {
                            if (idx % 2 !== 0) return;
                            const mapped = mapPoint(p, w, h);
                            snowParticles.push({
                                x: mapped.x,
                                y: mapped.y,
                                vy: Math.random() * 1.5 + 0.8,
                                vx: (Math.random() - 0.5) * 1.5,
                                alpha: 1.0,
                                color: s.isEraser ? '#ffffff' : s.color,
                                size: Math.max(2, Math.min(6, s.size / 3)),
                                sway: Math.random() * Math.PI * 2,
                                speed: Math.random() * 0.05 + 0.02,
                                amp: Math.random() * 2 + 0.5
                            });
                        });
                    });
                    strokes = [];
                    dissipateCooldown = 1.2;
                }
            }

            // Palm Trigger toggle with 0.5s hold (same robust logic as online app)
            if (palmDetected) {
                if (palmCooldown <= 0) {
                    palmHoldTimerValue += dt;
                    const reqTime = 0.5;
                    if (palmHoldTimerValue >= reqTime) {
                        isUIPanelOpen = !isUIPanelOpen;
                        document.getElementById('floating-ui-panel').className = isUIPanelOpen ? "absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 bg-slate-900/80 backdrop-blur-xl border border-slate-700/50 rounded-3xl p-8 shadow-2xl w-[90%] max-w-xl text-white select-none z-45 animate-fade-in block" : "hidden";
                        playToggleSound(isUIPanelOpen);
                        statusHud.innerText = isUIPanelOpen ? "控制面板已显示，食指悬停选择，大张手掌0.5秒关闭" : "控制面板已隐藏，在屏幕上涂鸦书写";
                        palmCooldown = 1.5;
                        palmHoldTimerValue = 0;
                    } else {
                        const progress = Math.min(100, Math.round((palmHoldTimerValue / reqTime) * 100));
                        statusHud.innerText = (isUIPanelOpen ? "正在关闭面板" : "正在弹出面板") + ": " + progress + "% ... 请保持手掌张开";
                    }
                }
            } else {
                palmHoldTimerValue = 0;
            }

            // Custom UI Selection tracking
            if (isUIPanelOpen && activeIndexPos) {
                const hud = document.getElementById('hover-hud');
                const ring = document.getElementById('hud-ring');
                const text = document.getElementById('hud-text');

                // Map index fingertip to true viewport client coordinates using bounding rect for 100% accurate element hit detection!
                const rect = canvas.getBoundingClientRect();
                const clientX = rect.left + (activeIndexPos.x / w) * rect.width;
                const clientY = rect.top + (activeIndexPos.y / h) * rect.height;

                const elem = document.elementFromPoint(clientX, clientY);
                let hitItemId = null;
                if (elem) {
                    const item = elem.closest('[data-gesture-item]');
                    if (item) hitItemId = item.getAttribute('data-gesture-item');
                }

                if (hitItemId) {
                    if (hitItemId === hoveredElementId) {
                        hoverProgress += dt / 0.55; // Snappy 0.55s hold selection matching webapp
                        if (hoverProgress >= 1.0) {
                            triggerAirAction(hitItemId);
                            hoverProgress = 0;
                            hoveredElementId = null;
                            hud.className = "hidden";
                        } else {
                            hud.className = "absolute -bottom-16 left-1/2 -translate-x-1/2 bg-slate-800/95 border border-slate-700 font-mono text-xs py-1 px-3 rounded-full flex items-center gap-2 shadow-lg block";
                            const dashOffset = 50.25 - (hoverProgress * 50.25);
                            ring.setAttribute('stroke-dashoffset', dashOffset);
                            text.innerText = "锁定中... " + Math.round(hoverProgress * 100) + "%";
                            if (Math.floor(hoverProgress * 10) > Math.floor((hoverProgress - dt) * 10)) playHoverTick();
                        }
                    } else {
                        hoveredElementId = hitItemId;
                        hoverProgress = 0.05;
                    }
                } else {
                    hoveredElementId = null;
                    hoverProgress = 0;
                    hud.className = "hidden";
                }

                // Fingertip cursor tracker
                ctx.save();
                ctx.shadowBlur = 8;
                ctx.shadowColor = '#10b981';
                ctx.fillStyle = '#10b981';
                ctx.beginPath();
                ctx.arc(activeIndexPos.x, activeIndexPos.y, 8, 0, Math.PI*2);
                ctx.fill();
                ctx.restore();
            }

            requestAnimationFrame(tick);
        }

        // Run on boot
        run();
        lucide.createIcons();
    </script>
</body>
</html>`;

    // Trigger instant browser download block
    const blob = new Blob([singleHTMLContent], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'Air_Gesture_Paint_System.html';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    setDebugMessage('📦 已成功生成单文件 HTML 并触发下载！');
  };

  return (
    <div 
      ref={containerRef}
      className="relative w-full h-full min-h-[500px] select-none bg-slate-950 overflow-hidden flex flex-col items-center justify-between"
    >
      {/* Loading Overlay HUD */}
      {loading && (
        <div className="absolute inset-0 bg-slate-950 z-50 flex flex-col items-center justify-center text-white">
          <Loader2 className="w-12 h-12 text-emerald-400 animate-spin mb-4" />
          <h3 className="text-lg font-bold">启动 Air-Gesture 智能识别系统</h3>
          <p className="text-xs text-slate-400 mt-2 max-w-sm text-center">
            {loadingProgress}
          </p>
        </div>
      )}

      {/* Screen Header Controls Toolbar */}
      <header className="absolute top-0 left-0 w-full flex justify-between items-center p-4 md:p-6 bg-gradient-to-b from-slate-950/80 to-transparent z-10 text-white select-none pointer-events-auto">
        <div className="flex items-center gap-3">
          <div className="p-2 bg-emerald-500/10 border border-emerald-500/20 rounded-xl">
            <Sparkles className="w-5 h-5 text-emerald-400 animate-pulse" />
          </div>
          <div>
            <h1 className="text-sm md:text-base font-bold leading-none tracking-tight">
              Air Gesture Paint
            </h1>
            <p className="text-[10px] md:text-xs text-slate-400 mt-1">
              隔空写字与融雪消散特效系统
            </p>
          </div>
        </div>

        {/* Floating Actions button list */}
        <div className="flex items-center gap-2">
          <button 
            onClick={handleUndo}
            disabled={strokesRef.current.length === 0}
            className="flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-slate-800/80 hover:bg-slate-800 text-slate-200 border border-slate-700/50 rounded-xl transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
            title="撤销上一步 (Undo)"
          >
            <Undo className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">撤销</span>
          </button>

          <button 
            onClick={handleClearAll}
            className="flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-red-500/10 hover:bg-red-500/20 text-red-400 border border-red-500/20 rounded-xl transition-all cursor-pointer"
            title="清空画布 (Clear All)"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>清空</span>
          </button>

          <button 
            onClick={downloadSingleHTML}
            className="flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-emerald-500 hover:bg-emerald-600 text-white rounded-xl shadow-lg transition-all cursor-pointer"
            title="导出为独立单文件 HTML"
          >
            <Download className="w-3.5 h-3.5" />
            <span>下载单文件 HTML</span>
          </button>
        </div>
      </header>

      {/* Embedded Real-time Camera Layer */}
      <video
        ref={videoRef}
        playsInline
        muted
        className="absolute w-1 h-1 opacity-0 pointer-events-none"
      />

      {/* Drawing Canvas Element */}
      <canvas
        ref={canvasRef}
        className="w-full h-full bg-slate-950 pointer-events-none block z-0"
      />

      {/* Floating UI Overlay Menu panel */}
      <FloatingUI
        isOpen={isUIPanelOpen}
        activeTool={activeTool}
        activeColor={activeColor}
        activeSize={activeSize}
        hoveredElementId={hoveredElementId}
        hoverProgress={hoverProgress}
        onSelectTool={setActiveTool}
        onSelectColor={(col) => { setActiveColor(col); setActiveTool('pen'); }}
        onSelectSize={setActiveSize}
      />

      {/* Error Frame display if camera initialization failed */}
      {hasCameraError && (
        <div className="absolute inset-x-6 top-24 bottom-20 bg-slate-900/90 border border-slate-800 rounded-3xl p-6 flex flex-col justify-center items-center text-center z-10 text-white backdrop-blur-sm">
          <AlertCircle className="w-12 h-12 text-red-500 mb-3 animate-pulse" />
          <h3 className="font-bold text-lg mb-1">未能连接到摄像头/载入模块</h3>
          <p className="text-xs text-slate-400 max-w-md mb-6 leading-relaxed">
            请确认您的设备安装了可用摄像头，并在浏览器顶栏中进行了【摄像头访问权授权】。本应用采用 MediaPipe 完成本地机器视觉处理，全过程无需上传云端，保障个人绝对隐私。
          </p>
          <button
            onClick={() => window.location.reload()}
            className="flex items-center gap-2 bg-indigo-500 hover:bg-indigo-600 px-5 py-2.5 rounded-xl font-medium shadow-lg hover:shadow-indigo-500/20 transition-all font-semibold text-sm cursor-pointer"
          >
            <RefreshCw className="w-4 h-4" />
            <span>重新加载系统</span>
          </button>
        </div>
      )}

      {/* HUD Scaling Overlay */}
      {isScalingState && (
        <div className="absolute top-[80px] left-1/2 -translate-x-1/2 px-4 py-1.5 rounded-full bg-purple-500/10 border border-purple-500/30 text-purple-300 font-mono text-xs flex items-center gap-2 animate-pulse z-30">
          <span>双手缩放激活中</span>
        </div>
      )}

      {/* Footer Diagnostic Feed bar */}
      <footer className="absolute bottom-0 left-0 w-full p-4 md:p-6 bg-gradient-to-t from-slate-950/90 to-transparent z-10 flex flex-col gap-2 pointer-events-none select-none">
        <div className="flex flex-col md:flex-row justify-between items-center gap-2 w-full">
          <div className="flex items-center gap-2 bg-slate-900/90 border border-slate-800/80 px-4 py-2 rounded-full shadow-lg shadow-black/40">
            <span className="w-2.5 h-2.5 bg-emerald-400 rounded-full animate-ping flex-shrink-0" />
            <span className="text-xs font-semibold text-emerald-300 tracking-wide">
              {debugMessage}
            </span>
          </div>

          <div className="text-[10px] md:text-xs text-slate-400 bg-slate-900/60 backdrop-blur-md border border-slate-800/50 px-4 py-2 rounded-full select-none shadow">
            手势指引：🖐️ <span class="text-amber-400">大张五指</span> 弹出/隐藏面板 | 🤏 <span class="font-bold text-white">食拇捏合</span> 写字 | ✌️ <span class="text-emerald-400">食中指张开</span> 雪花融化 | 👐 <span class="text-indigo-400">两手食指</span> 拉伸缩放字迹
          </div>
        </div>
      </footer>
    </div>
  );
};
