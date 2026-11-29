import { Config } from '@remotion/cli/config';

Config.setPublicDir('../docs/media/marketing/source');
Config.setVideoImageFormat('jpeg');
Config.setJpegQuality(90);
Config.setStillImageFormat('png');
Config.setColorSpace('bt709');
Config.setConcurrency(4);
Config.setOverwriteOutput(true);

if (process.env.BARKLARM_BROWSER) {
  Config.setBrowserExecutable(process.env.BARKLARM_BROWSER);
}
