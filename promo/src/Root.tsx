import React from 'react';
import { Composition } from 'remotion';
import { Loop, PortraitPromo, Promo, SocialPreview } from './Promo';
import { Hero, LinkedIn, OpenGraph, Poster, Square } from './Stills';

export const RemotionRoot: React.FC = () => (
  <>
    <Composition id="BarklarmPromo" component={Promo} durationInFrames={1080} fps={30} width={1920} height={1080} />
    <Composition
      id="BarklarmPortrait"
      component={PortraitPromo}
      durationInFrames={1080}
      fps={30}
      width={1080}
      height={1920}
    />
    <Composition
      id="BarklarmSocialPreview"
      component={SocialPreview}
      durationInFrames={450}
      fps={30}
      width={1080}
      height={1920}
    />
    <Composition id="BarklarmLoop" component={Loop} durationInFrames={180} fps={15} width={800} height={450} />
    <Composition id="BarklarmHero" component={Hero} durationInFrames={1} fps={30} width={1600} height={900} />
    <Composition id="BarklarmOpenGraph" component={OpenGraph} durationInFrames={1} fps={30} width={1200} height={630} />
    <Composition id="BarklarmLinkedIn" component={LinkedIn} durationInFrames={1} fps={30} width={1200} height={630} />
    <Composition id="BarklarmSquare" component={Square} durationInFrames={1} fps={30} width={1080} height={1080} />
    <Composition id="BarklarmPoster" component={Poster} durationInFrames={1} fps={30} width={1280} height={720} />
  </>
);

export default RemotionRoot;
