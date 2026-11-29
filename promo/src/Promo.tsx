import React from 'react';
import {
  AbsoluteFill,
  Easing,
  Img,
  interpolate,
  OffthreadVideo,
  Sequence,
  spring,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from 'remotion';

const FONT = '-apple-system, BlinkMacSystemFont, "SF Pro Display", "Helvetica Neue", sans-serif';
const C = {
  bg: '#0b0d10',
  panel: '#14171c',
  text: '#f5f7fb',
  muted: '#a7b0be',
  dim: '#6f7886',
  line: '#2a303a',
  blue: '#0a84ff',
  red: '#ff453a',
  green: '#30d158',
  teal: '#19b8c9',
};
const clamp = { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' } as const;

const fadeIn = (frame: number, start = 0, end = 14) =>
  interpolate(frame, [start, end], [0, 1], { ...clamp, easing: Easing.out(Easing.cubic) });

const Grid: React.FC = () => (
  <AbsoluteFill
    style={{
      backgroundImage:
        'linear-gradient(rgba(255,255,255,0.025) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.025) 1px, transparent 1px)',
      backgroundSize: '72px 72px',
      maskImage: 'radial-gradient(ellipse at 50% 45%, black 15%, transparent 78%)',
      WebkitMaskImage: 'radial-gradient(ellipse at 50% 45%, black 15%, transparent 78%)',
    }}
  />
);

const Brand: React.FC<{ size?: number; nameSize?: number }> = ({ size = 56, nameSize = 38 }) => (
  <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
    <Img src={staticFile('brand/icon.png')} style={{ width: size, height: size, objectFit: 'contain' }} />
    <span style={{ fontFamily: FONT, fontSize: nameSize, fontWeight: 720, letterSpacing: -1.2, color: C.text }}>
      Barklarm
    </span>
  </div>
);

const DemoBadge: React.FC<{ portrait?: boolean; analysis?: boolean }> = ({ portrait = false, analysis = false }) => (
  <div
    style={{
      position: 'absolute',
      right: portrait ? 54 : 64,
      bottom: portrait ? 42 : 34,
      display: 'flex',
      gap: 12,
      alignItems: 'center',
      padding: '8px 12px',
      borderRadius: 8,
      border: `1px solid ${C.line}`,
      background: 'rgba(11,13,16,0.82)',
      color: C.dim,
      fontFamily: FONT,
      fontSize: portrait ? 20 : 16,
      letterSpacing: 0.2,
    }}
  >
    <span style={{ width: 7, height: 7, borderRadius: 4, background: analysis ? C.teal : C.dim }} />
    Synthetic demo data · browser mock capture{analysis ? ' · analysis timing condensed' : ''}
  </div>
);

const EcosystemTag: React.FC<{ portrait?: boolean }> = ({ portrait = false }) => (
  <div
    style={{
      position: 'absolute',
      bottom: portrait ? 116 : 42,
      left: portrait ? 54 : 64,
      color: C.dim,
      fontFamily: FONT,
      fontSize: portrait ? 22 : 17,
      letterSpacing: 0.3,
    }}
  >
    Part of the Iterchange ecosystem
  </div>
);

const AppFrame: React.FC<{ children: React.ReactNode; style?: React.CSSProperties }> = ({ children, style }) => (
  <div
    style={{
      position: 'relative',
      borderRadius: 20,
      border: `1px solid ${C.line}`,
      background: C.panel,
      boxShadow: '0 34px 90px rgba(0,0,0,0.48)',
      overflow: 'hidden',
      ...style,
    }}
  >
    {children}
  </div>
);

const SceneFade: React.FC<{ duration: number; children: React.ReactNode }> = ({ duration, children }) => {
  const frame = useCurrentFrame();
  const opacity = interpolate(frame, [0, 10, duration - 10, duration], [0, 1, 1, 0], clamp);
  return <AbsoluteFill style={{ opacity }}>{children}</AbsoluteFill>;
};

const Scene: React.FC<{ from: number; duration: number; children: React.ReactNode }> = ({
  from,
  duration,
  children,
}) => (
  <Sequence from={from} durationInFrames={duration}>
    <SceneFade duration={duration}>{children}</SceneFade>
  </Sequence>
);

const IntroScene: React.FC<{ portrait?: boolean }> = ({ portrait = false }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const logo = spring({ frame, fps, config: { damping: 18, mass: 0.9 } });
  const title = spring({ frame: frame - 8, fps, config: { damping: 200 } });
  const tag = fadeIn(frame, 18, 34);
  return (
    <AbsoluteFill style={{ background: C.bg, alignItems: 'center', justifyContent: 'center' }}>
      <Grid />
      <div style={{ alignItems: 'center', transform: `scale(${0.86 + logo * 0.14})`, opacity: logo }}>
        <Img
          src={staticFile('brand/icon.png')}
          style={{ width: portrait ? 150 : 128, height: portrait ? 150 : 128, objectFit: 'contain' }}
        />
      </div>
      <div
        style={{
          fontFamily: FONT,
          fontSize: portrait ? 116 : 112,
          lineHeight: 1,
          fontWeight: 760,
          letterSpacing: -5,
          color: C.text,
          marginTop: 18,
          opacity: title,
          transform: `translateY(${(1 - title) * 26}px)`,
        }}
      >
        Barklarm
      </div>
      <div
        style={{
          fontFamily: FONT,
          fontSize: portrait ? 46 : 42,
          color: C.muted,
          marginTop: 22,
          opacity: tag,
          letterSpacing: -0.8,
        }}
      >
        The radiator for the AI age.
      </div>
      <div
        style={{
          position: 'absolute',
          bottom: portrait ? 116 : 42,
          color: C.dim,
          fontFamily: FONT,
          fontSize: portrait ? 22 : 17,
        }}
      >
        Free · Open source · Local-first
      </div>
      <DemoBadge portrait={portrait} />
    </AbsoluteFill>
  );
};

type StorySceneProps = {
  eyebrow: string;
  title: string;
  media: string[];
  duration: number;
  portrait?: boolean;
  chips?: string[];
  note?: string;
  analysis?: boolean;
  mediaHeight?: number;
};

const StoryScene: React.FC<StorySceneProps> = ({
  eyebrow,
  title,
  media,
  duration,
  portrait = false,
  chips = [],
  note,
  analysis = false,
  mediaHeight,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const enter = spring({ frame, fps, config: { damping: 200, mass: 0.85 } });
  const mediaEnter = spring({ frame: frame - 8, fps, config: { damping: 200, mass: 0.9 } });
  const segment = Math.floor(duration / media.length);
  return (
    <AbsoluteFill style={{ background: C.bg }}>
      <Grid />
      <div
        style={{
          position: 'absolute',
          left: portrait ? 64 : 88,
          top: portrait ? 112 : 178,
          width: portrait ? 952 : 590,
          opacity: enter,
          transform: `translateY(${(1 - enter) * 24}px)`,
        }}
      >
        <div
          style={{
            fontFamily: FONT,
            fontSize: portrait ? 25 : 19,
            fontWeight: 700,
            letterSpacing: 3.2,
            color: C.teal,
            textTransform: 'uppercase',
          }}
        >
          {eyebrow}
        </div>
        <div
          style={{
            fontFamily: FONT,
            fontSize: portrait ? 62 : 68,
            lineHeight: 1.08,
            fontWeight: 740,
            letterSpacing: -2.4,
            color: C.text,
            marginTop: 22,
            whiteSpace: 'pre-line',
          }}
        >
          {title}
        </div>
        {chips.length > 0 ? (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginTop: 26 }}>
            {chips.map((chip) => (
              <span
                key={chip}
                style={{
                  padding: '9px 13px',
                  borderRadius: 8,
                  border: `1px solid ${C.line}`,
                  background: C.panel,
                  color: C.muted,
                  fontFamily: FONT,
                  fontSize: portrait ? 23 : 18,
                }}
              >
                {chip}
              </span>
            ))}
          </div>
        ) : null}
        {note ? (
          <div style={{ marginTop: 24, color: C.dim, fontFamily: FONT, fontSize: portrait ? 25 : 20, lineHeight: 1.4 }}>
            {note}
          </div>
        ) : null}
      </div>
      <div
        style={{
          position: 'absolute',
          left: portrait ? 60 : 748,
          right: portrait ? 60 : 72,
          top: portrait ? 590 : 138,
          height: portrait ? (mediaHeight ?? 1080) : 792,
          opacity: mediaEnter,
          transform: `translateY(${(1 - mediaEnter) * 34}px) scale(${0.985 + mediaEnter * 0.015})`,
        }}
      >
        <AppFrame style={{ width: '100%', height: '100%' }}>
          {media.map((src, index) => (
            <Sequence key={src} from={index * segment} durationInFrames={segment}>
              <OffthreadVideo
                src={staticFile(src)}
                style={{ width: '100%', height: '100%', objectFit: 'contain', background: '#101216' }}
              />
            </Sequence>
          ))}
        </AppFrame>
      </div>
      <DemoBadge portrait={portrait} analysis={analysis} />
      <EcosystemTag portrait={portrait} />
    </AbsoluteFill>
  );
};

const ClosingScene: React.FC<{ portrait?: boolean }> = ({ portrait = false }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const logo = spring({ frame, fps, config: { damping: 18 } });
  const copy = spring({ frame: frame - 6, fps, config: { damping: 200 } });
  return (
    <AbsoluteFill style={{ background: C.bg, alignItems: 'center', justifyContent: 'center' }}>
      <Grid />
      <div style={{ alignItems: 'center', opacity: logo, transform: `scale(${0.9 + logo * 0.1})` }}>
        <Img
          src={staticFile('brand/icon.png')}
          style={{ width: portrait ? 132 : 108, height: portrait ? 132 : 108, objectFit: 'contain' }}
        />
      </div>
      <div
        style={{
          fontFamily: FONT,
          fontSize: portrait ? 58 : 60,
          lineHeight: 1.14,
          fontWeight: 730,
          letterSpacing: -2,
          color: C.text,
          textAlign: 'center',
          maxWidth: portrait ? 940 : 1320,
          marginTop: 26,
          opacity: copy,
          whiteSpace: 'pre-line',
        }}
      >
        Know what broke. Understand why.{'\n'}Know what to do next.
      </div>
      <div style={{ fontFamily: FONT, fontSize: portrait ? 36 : 32, color: C.muted, marginTop: 26, opacity: copy }}>
        Free. Open source. Local-first.
      </div>
      <div
        style={{
          fontFamily: FONT,
          fontSize: portrait ? 31 : 28,
          color: C.teal,
          fontWeight: 650,
          marginTop: 18,
          opacity: copy,
        }}
      >
        barklarm.com
      </div>
      <DemoBadge portrait={portrait} />
      <EcosystemTag portrait={portrait} />
    </AbsoluteFill>
  );
};

const scenes = [
  {
    from: 0,
    duration: 120,
    eyebrow: '',
    title: '',
    media: [] as string[],
    chips: [] as string[],
    note: undefined,
    analysis: false,
  },
  {
    from: 120,
    duration: 150,
    eyebrow: '01 · Monitor',
    title: 'More projects.\nMore agents.\nMore things to keep an eye on.',
    media: ['recordings/healthy.mp4'],
    chips: [] as string[],
    note: undefined,
    analysis: false,
  },
  {
    from: 270,
    duration: 210,
    eyebrow: '02 · Detect',
    title: 'When something breaks,\nsee exactly where it failed.',
    media: ['recordings/failure-overview.mp4', 'recordings/failure-detail.mp4'],
    chips: ['GitHub Actions', 'Run 1001 · attempt 1'],
    note: undefined,
    analysis: false,
  },
  {
    from: 480,
    duration: 240,
    eyebrow: '03 · Understand',
    title: 'Built-in local AI helps you understand why and what to do next.',
    media: ['recordings/diagnosis.mp4'],
    chips: ['Cited evidence', 'Recommended next steps'],
    note: 'Model interpretation of synthetic evidence. Verify before acting.',
    analysis: true,
  },
  {
    from: 720,
    duration: 240,
    eyebrow: '04 · Investigate',
    title: 'Give your coding agent the context it needs to investigate the failure.',
    media: ['recordings/handoff.mp4'],
    chips: ['Trusted task', 'Untrusted evidence boundary'],
    note: 'Nothing is sent automatically.',
    analysis: false,
  },
  {
    from: 960,
    duration: 120,
    eyebrow: '',
    title: '',
    media: [] as string[],
    chips: [] as string[],
    note: undefined,
    analysis: false,
  },
];

export const Promo: React.FC = () => (
  <AbsoluteFill style={{ background: C.bg }}>
    <Scene from={0} duration={120}>
      <IntroScene />
    </Scene>
    {scenes.slice(1, -1).map((scene) => (
      <Scene key={scene.from} from={scene.from} duration={scene.duration}>
        <StoryScene {...scene} />
      </Scene>
    ))}
    <Scene from={960} duration={120}>
      <ClosingScene />
    </Scene>
  </AbsoluteFill>
);

export const PortraitPromo: React.FC = () => (
  <AbsoluteFill style={{ background: C.bg }}>
    <Scene from={0} duration={120}>
      <IntroScene portrait />
    </Scene>
    {scenes.slice(1, -1).map((scene) => (
      <Scene key={scene.from} from={scene.from} duration={scene.duration}>
        <StoryScene {...scene} portrait mediaHeight={scene.from === 120 ? 720 : undefined} />
      </Scene>
    ))}
    <Scene from={960} duration={120}>
      <ClosingScene portrait />
    </Scene>
  </AbsoluteFill>
);

export const SocialPreview: React.FC = () => (
  <AbsoluteFill style={{ background: C.bg }}>
    <Scene from={0} duration={45}>
      <IntroScene portrait />
    </Scene>
    <Scene from={45} duration={45}>
      <StoryScene {...scenes[1]} duration={45} portrait mediaHeight={720} />
    </Scene>
    <Scene from={90} duration={90}>
      <StoryScene {...scenes[2]} duration={90} portrait />
    </Scene>
    <Scene from={180} duration={105}>
      <StoryScene {...scenes[3]} duration={105} portrait />
    </Scene>
    <Scene from={285} duration={105}>
      <StoryScene {...scenes[4]} duration={105} portrait />
    </Scene>
    <Scene from={390} duration={60}>
      <ClosingScene portrait />
    </Scene>
  </AbsoluteFill>
);

const LoopCard: React.FC<{ image: string; step: string; title: string; accent: string }> = ({
  image,
  step,
  title,
  accent,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const enter = spring({ frame, fps, config: { damping: 200 } });
  const scale = interpolate(frame, [0, 75], [1, 1.035], clamp);
  return (
    <AbsoluteFill style={{ background: C.bg }}>
      <Grid />
      <div
        style={{
          position: 'absolute',
          left: 38,
          top: 30,
          fontFamily: FONT,
          fontSize: 17,
          letterSpacing: 2.4,
          color: accent,
          fontWeight: 720,
        }}
      >
        {step}
      </div>
      <div
        style={{
          position: 'absolute',
          left: 38,
          top: 60,
          fontFamily: FONT,
          fontSize: 34,
          lineHeight: 1.1,
          fontWeight: 730,
          color: C.text,
          letterSpacing: -1,
        }}
      >
        {title}
      </div>
      <div
        style={{
          position: 'absolute',
          left: 150,
          top: 118,
          width: 620,
          height: 302,
          opacity: enter,
          transform: `scale(${scale})`,
        }}
      >
        <AppFrame style={{ width: '100%', height: '100%' }}>
          <Img
            src={staticFile(image)}
            style={{ width: '100%', height: '100%', objectFit: 'contain', background: '#101216' }}
          />
        </AppFrame>
      </div>
      <div style={{ position: 'absolute', right: 30, bottom: 20, color: C.dim, fontFamily: FONT, fontSize: 12 }}>
        Synthetic demo data
      </div>
    </AbsoluteFill>
  );
};

const LoopClosing: React.FC = () => (
  <AbsoluteFill style={{ background: C.bg, alignItems: 'center', justifyContent: 'center' }}>
    <Grid />
    <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
      <Img src={staticFile('brand/icon.png')} style={{ width: 58, height: 58, objectFit: 'contain' }} />
      <span style={{ fontFamily: FONT, fontSize: 34, fontWeight: 740, color: C.text, letterSpacing: -1 }}>
        Barklarm
      </span>
    </div>
    <div
      style={{
        fontFamily: FONT,
        fontSize: 34,
        lineHeight: 1.12,
        fontWeight: 730,
        color: C.text,
        textAlign: 'center',
        marginTop: 18,
      }}
    >
      Know what broke. Understand why. Know what to do next.
    </div>
    <div style={{ fontFamily: FONT, fontSize: 19, color: C.teal, marginTop: 14 }}>
      Free. Open source. Local-first. · barklarm.com
    </div>
    <div style={{ position: 'absolute', left: 30, bottom: 18, fontFamily: FONT, fontSize: 11, color: C.dim }}>
      Part of the Iterchange ecosystem
    </div>
    <div style={{ position: 'absolute', right: 30, bottom: 18, fontFamily: FONT, fontSize: 11, color: C.dim }}>
      Synthetic demo data
    </div>
  </AbsoluteFill>
);

export const Loop: React.FC = () => (
  <AbsoluteFill style={{ background: C.bg }}>
    <Scene from={0} duration={30}>
      <LoopCard image="captures/healthy.png" step="01 · MONITOR" title="One glance. Every system." accent={C.green} />
    </Scene>
    <Scene from={30} duration={30}>
      <LoopCard image="captures/radiator.png" step="02 · DETECT" title="See exactly where it failed." accent={C.red} />
    </Scene>
    <Scene from={60} duration={45}>
      <LoopCard
        image="captures/diagnosis.png"
        step="03 · UNDERSTAND"
        title="Cited evidence. Clear next steps."
        accent={C.teal}
      />
    </Scene>
    <Scene from={105} duration={45}>
      <LoopCard
        image="captures/handoff-full.png"
        step="04 · INVESTIGATE"
        title="Give your agent the context."
        accent={C.blue}
      />
    </Scene>
    <Scene from={150} duration={30}>
      <LoopClosing />
    </Scene>
  </AbsoluteFill>
);
