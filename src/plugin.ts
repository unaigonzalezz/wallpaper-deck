import streamDeck from "@elgato/streamdeck";
import { WallpaperChange } from './actions/change-wallpaper';
import { LoadPlaylist } from './actions/load-playlist';
import { RandomWallpaper } from './actions/random-wallpaper';
import { DesktopIcons, MuteToggle, PlayPause, StopWallpaper } from './actions/engine-controls';
import { CurrentWallpaper, NextWallpaper, PlaylistPosition, PreviousWallpaper } from './actions/playlist-navigation';
import { WallpaperMosaic } from './actions/wallpaper-mosaic';

streamDeck.logger.setLevel("trace");

streamDeck.actions.registerAction(new WallpaperChange());
streamDeck.actions.registerAction(new RandomWallpaper());
streamDeck.actions.registerAction(new LoadPlaylist());
streamDeck.actions.registerAction(new PlayPause());
streamDeck.actions.registerAction(new MuteToggle());
streamDeck.actions.registerAction(new PreviousWallpaper());
streamDeck.actions.registerAction(new NextWallpaper());
streamDeck.actions.registerAction(new CurrentWallpaper());
streamDeck.actions.registerAction(new PlaylistPosition());
streamDeck.actions.registerAction(new StopWallpaper());
streamDeck.actions.registerAction(new DesktopIcons());
streamDeck.actions.registerAction(new WallpaperMosaic());

streamDeck.connect();
