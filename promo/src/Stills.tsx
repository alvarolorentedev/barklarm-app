import React from 'react';
import { AbsoluteFill, Img, staticFile } from 'remotion';

const FONT = '-apple-system, BlinkMacSystemFont, "SF Pro Display", "Helvetica Neue", sans-serif';
const C = {
  bg: '#0b0d10',
  panel: '#14171c',
  text: '#f5f7fb',
  muted: '#a7b0be',
  dim: '#6f7886',
  line: '#2a303a',
  teal: '#19b8c9',
};

const Grid: React.FC = () => (
  <AbsoluteFill
    style={{
      backgroundImage:
        'linear-gradient(rgba(255,255,255,0.025) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.025) 1px, transparent 1px)',
      backgroundSize: '72px 72px',
      maskImage: 'radial-gradient(ellipse at 50% 45%, black 10%, transparent 80%)',
      WebkitMaskImage: 'radial-gradient(ellipse at 50% 45%, black 10%, transparent 80%)',
    }}
  />
);

const Brand: React.FC<{ size?: number; nameSize?: number }> = ({ size = 48, nameSize = 34 }) => (
  <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
    <Img src={staticFile('brand/icon.png')} style={{ width: size, height: size, objectFit: 'contain' }} />
    <span style={{ fontFamily: FONT, fontSize: nameSize, fontWeight: 740, letterSpacing: -1.1, color: C.text }}>
      Barklarm
    </span>
  </div>
);

const Panel: React.FC<{
  src: string;
  label: string;
  style: React.CSSProperties;
  fit?: 'contain' | 'cover';
  position?: string;
}> = ({ src, label, style, fit = 'contain', position = 'center' }) => (
  <div style={{ position: 'absolute', ...style }}>
    <div
      style={{
        fontFamily: FONT,
        fontSize: 15,
        fontWeight: 700,
        letterSpacing: 2.2,
        color: C.teal,
        marginBottom: 10,
        textTransform: 'uppercase',
      }}
    >
      {label}
    </div>
    <div
      style={{
        width: '100%',
        height: 'calc(100% - 28px)',
        borderRadius: 14,
        border: `1px solid ${C.line}`,
        background: C.panel,
        overflow: 'hidden',
        boxShadow: '0 24px 60px rgba(0,0,0,0.35)',
      }}
    >
      <Img src={staticFile(src)} style={{ width: '100%', height: '100%', objectFit: fit, objectPosition: position }} />
    </div>
  </div>
);

const Ecosystem: React.FC<{ style?: React.CSSProperties }> = ({ style }) => (
  <div style={{ position: 'absolute', fontFamily: FONT, fontSize: 15, color: C.dim, letterSpacing: 0.2, ...style }}>
    Part of the Iterchange ecosystem
  </div>
);

const Synthetic: React.FC<{ style?: React.CSSProperties }> = ({ style }) => (
  <div style={{ position: 'absolute', fontFamily: FONT, fontSize: 13, color: C.dim, ...style }}>
    Synthetic demo data · browser mock capture
  </div>
);

export const Hero: React.FC = () => (
  <AbsoluteFill style={{ background: C.bg }}>
    <Grid />
    <div style={{ position: 'absolute', left: 72, top: 54 }}>
      <Brand />
    </div>
    <div style={{ position: 'absolute', right: 72, top: 70, fontFamily: FONT, fontSize: 23, color: C.muted }}>
      The radiator for the AI age.
    </div>
    <div
      style={{
        position: 'absolute',
        left: 72,
        top: 132,
        fontFamily: FONT,
        fontSize: 62,
        lineHeight: 1.04,
        fontWeight: 760,
        letterSpacing: -2.4,
        color: C.text,
        whiteSpace: 'pre-line',
      }}
    >
      Know what broke.{'\n'}Understand why.{'\n'}Know what to do next.
    </div>
    <Panel src="captures/radiator.png" label="01 · Detect" style={{ left: 72, top: 342, width: 760, height: 474 }} />
    <Panel
      src="captures/diagnosis.png"
      label="02 · Understand"
      style={{ left: 872, top: 342, width: 656, height: 300 }}
    />
    <Panel src="captures/next-steps.png" label="03 · Act" style={{ left: 872, top: 674, width: 656, height: 142 }} />
    <Ecosystem style={{ left: 72, bottom: 30 }} />
    <Synthetic style={{ right: 72, bottom: 30 }} />
  </AbsoluteFill>
);

export const OpenGraph: React.FC = () => (
  <AbsoluteFill style={{ background: C.bg }}>
    <Grid />
    <div style={{ position: 'absolute', left: 54, top: 48 }}>
      <Brand size={44} nameSize={31} />
    </div>
    <div
      style={{
        position: 'absolute',
        left: 54,
        top: 142,
        width: 405,
        fontFamily: FONT,
        fontSize: 55,
        lineHeight: 1.04,
        fontWeight: 750,
        letterSpacing: -2.1,
        color: C.text,
      }}
    >
      The radiator for the AI age.
    </div>
    <div
      style={{
        position: 'absolute',
        left: 54,
        top: 350,
        width: 390,
        fontFamily: FONT,
        fontSize: 27,
        lineHeight: 1.35,
        color: C.muted,
        whiteSpace: 'pre-line',
      }}
    >
      Know what broke.{'\n'}Understand why.{'\n'}Know what to do next.
    </div>
    <div
      style={{
        position: 'absolute',
        left: 54,
        top: 500,
        fontFamily: FONT,
        fontSize: 19,
        color: C.teal,
        fontWeight: 650,
      }}
    >
      Free. Open source. Local-first.
    </div>
    <Panel
      src="captures/radiator.png"
      label="Detect"
      style={{ left: 500, top: 54, width: 646, height: 298 }}
      fit="cover"
      position="top"
    />
    <Panel
      src="captures/diagnosis.png"
      label="Understand"
      style={{ left: 500, top: 378, width: 646, height: 198 }}
      fit="cover"
      position="top"
    />
    <Ecosystem style={{ left: 54, bottom: 24 }} />
    <Synthetic style={{ right: 54, bottom: 24 }} />
  </AbsoluteFill>
);

export const LinkedIn: React.FC = () => (
  <AbsoluteFill style={{ background: C.bg }}>
    <Grid />
    <div style={{ position: 'absolute', left: 54, top: 42 }}>
      <Brand size={42} nameSize={30} />
    </div>
    <div
      style={{
        position: 'absolute',
        left: 54,
        top: 116,
        right: 54,
        fontFamily: FONT,
        fontSize: 47,
        lineHeight: 1.08,
        fontWeight: 750,
        letterSpacing: -1.7,
        color: C.text,
      }}
    >
      Know what broke. Understand why. Know what to do next.
    </div>
    <Panel
      src="captures/radiator.png"
      label="Glanceable monitoring"
      style={{ left: 54, top: 224, width: 606, height: 330 }}
      fit="cover"
      position="top"
    />
    <Panel
      src="captures/diagnosis.png"
      label="Cited local AI"
      style={{ left: 696, top: 224, width: 450, height: 214 }}
      fit="cover"
      position="top"
    />
    <Panel
      src="captures/next-steps.png"
      label="Actionable next steps"
      style={{ left: 696, top: 466, width: 450, height: 88 }}
      fit="cover"
      position="top"
    />
    <Ecosystem style={{ left: 54, bottom: 22 }} />
    <Synthetic style={{ right: 54, bottom: 22 }} />
  </AbsoluteFill>
);

export const Square: React.FC = () => (
  <AbsoluteFill style={{ background: C.bg }}>
    <Grid />
    <div style={{ position: 'absolute', left: 60, top: 50 }}>
      <Brand size={52} nameSize={37} />
    </div>
    <div
      style={{
        position: 'absolute',
        left: 60,
        top: 142,
        right: 60,
        fontFamily: FONT,
        fontSize: 59,
        lineHeight: 1.05,
        fontWeight: 760,
        letterSpacing: -2.3,
        color: C.text,
      }}
    >
      The radiator for the AI age.
    </div>
    <div
      style={{ position: 'absolute', left: 60, top: 288, right: 60, fontFamily: FONT, fontSize: 29, color: C.muted }}
    >
      Know what broke. Understand why. Know what to do next.
    </div>
    <Panel
      src="captures/radiator.png"
      label="Detect"
      style={{ left: 60, top: 370, width: 960, height: 336 }}
      fit="cover"
      position="top"
    />
    <Panel
      src="captures/diagnosis.png"
      label="Understand"
      style={{ left: 60, top: 748, width: 500, height: 224 }}
      fit="cover"
      position="top"
    />
    <Panel
      src="captures/next-steps.png"
      label="Act"
      style={{ left: 596, top: 748, width: 424, height: 112 }}
      fit="cover"
      position="top"
    />
    <Ecosystem style={{ left: 60, bottom: 22 }} />
    <Synthetic style={{ right: 60, bottom: 22 }} />
  </AbsoluteFill>
);

export const Poster: React.FC = () => (
  <AbsoluteFill style={{ background: C.bg }}>
    <Grid />
    <div style={{ position: 'absolute', left: 54, top: 44 }}>
      <Brand size={44} nameSize={31} />
    </div>
    <div
      style={{
        position: 'absolute',
        left: 54,
        top: 152,
        width: 445,
        fontFamily: FONT,
        fontSize: 56,
        lineHeight: 1.05,
        fontWeight: 750,
        letterSpacing: -2,
        color: C.text,
      }}
    >
      Built-in local AI helps you understand why.
    </div>
    <div
      style={{
        position: 'absolute',
        left: 54,
        top: 410,
        width: 420,
        fontFamily: FONT,
        fontSize: 27,
        lineHeight: 1.35,
        color: C.muted,
      }}
    >
      Cited evidence. Recommended next steps. Context for your coding agent.
    </div>
    <div
      style={{
        position: 'absolute',
        left: 54,
        top: 570,
        fontFamily: FONT,
        fontSize: 20,
        color: C.teal,
        fontWeight: 650,
      }}
    >
      Free. Open source. Local-first.
    </div>
    <Panel src="captures/diagnosis.png" label="AI analysis" style={{ left: 548, top: 74, width: 678, height: 372 }} />
    <Panel
      src="captures/next-steps.png"
      label="What to do next"
      style={{ left: 548, top: 486, width: 678, height: 176 }}
    />
    <Ecosystem style={{ left: 54, bottom: 24 }} />
    <Synthetic style={{ right: 54, bottom: 24 }} />
  </AbsoluteFill>
);
