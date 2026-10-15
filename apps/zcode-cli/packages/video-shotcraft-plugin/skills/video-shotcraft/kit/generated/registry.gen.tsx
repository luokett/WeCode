// 本文件由 kit/scripts/gen-registry.mjs 生成，请勿手改。
import type { FC } from "react";
import { Basic3DScene as Shot0 } from "../../demos/camera/basic-3d-scene/Basic3DScene";
import { CrashImpactReal as Shot1 } from "../../demos/camera/crash-zoom-punch/CrashImpactReal";
import { CrashZoomReal as Shot2 } from "../../demos/camera/crash-zoom-punch/CrashZoomReal";
import { CursorFlyover as Shot3 } from "../../demos/camera/cursor-flyover/CursorFlyover";
import { MultiplaneReal as Shot4 } from "../../demos/camera/depth-layer-moves/MultiplaneReal";
import { GrazeFaceTour as Shot5 } from "../../demos/camera/graze-face-tour/GrazeFaceTour";
import { OverheadTabletopDrop as Shot6 } from "../../demos/camera/overhead-camera-moves/OverheadTabletopDrop";
import { TiltReveal as Shot7 } from "../../demos/camera/overhead-camera-moves/TiltReveal";
import { DroneDiveLanding as Shot8 } from "../../demos/camera/space-camera-moves/DroneDiveLanding";
import { ExplodedView as Shot9 } from "../../demos/camera/space-camera-moves/ExplodedView";
import { SteepTiltGlide as Shot10 } from "../../demos/camera/steep-tilt-glide/SteepTiltGlide";
import { BulletTimeFreezeOrbit as Shot11 } from "../../demos/camera/tension-camera-moves/BulletTimeFreezeOrbit";
import { PullBackIsolation as Shot12 } from "../../demos/camera/tension-camera-moves/PullBackIsolation";
import { Terminal3D as Shot13 } from "../../demos/camera/terminal-3d/Terminal3D";
import { BeforeAfterSliderScrub as Shot14 } from "../../demos/data/before-after-slider-scrub/BeforeAfterSliderScrub";
import { AxisRescaleShockV2 as Shot15 } from "../../demos/data/chart-live-moves/AxisRescaleShockV2";
import { OscilloscopeStreamV2 as Shot16 } from "../../demos/data/chart-live-moves/OscilloscopeStreamV2";
import { UnitDotSwarmRegroupV2 as Shot17 } from "../../demos/data/chart-live-moves/UnitDotSwarmRegroupV2";
import { NeedleSweepSelftest as Shot18 } from "../../demos/data/gauge-readout-moves/NeedleSweepSelftest";
import { TapeScrollFixedPointer as Shot19 } from "../../demos/data/gauge-readout-moves/TapeScrollFixedPointer";
import { ChangelogScrollBrake as Shot20 } from "../../demos/data/scroll-brake-moves/ChangelogScrollBrake";
import { TimelineTravel as Shot21 } from "../../demos/data/timeline-travel/TimelineTravel";
import { AssembleThenTypeFlyin as Shot22 } from "../../demos/effects/assemble-then-type-flyin/AssembleThenTypeFlyin";
import { AuroraBloomBgFlip as Shot23 } from "../../demos/effects/aurora-bloom-bg-flip/AuroraBloomBgFlip";
import { BrandFrameSnap as Shot24 } from "../../demos/effects/brand-frame-snap/BrandFrameSnap";
import { ReticleLockOn as Shot25 } from "../../demos/effects/fui-hud-moves/ReticleLockOn";
import { FlylineArc as Shot26 } from "../../demos/effects/glow-flyline-moves/FlylineArc";
import { GlowOrbAmbient as Shot27 } from "../../demos/effects/glow-flyline-moves/GlowOrbAmbient";
import { OrbFlylineRelay as Shot28 } from "../../demos/effects/glow-flyline-moves/OrbFlylineRelay";
import { AttentionBounce as Shot29 } from "../../demos/effects/icon-performance-moves/AttentionBounce";
import { AnimeImpact as Shot30 } from "../../demos/effects/impact-feedback/AnimeImpact";
import { HitCounter as Shot31 } from "../../demos/effects/impact-feedback/HitCounter";
import { SheenSweepRetry as Shot32 } from "../../demos/effects/light-play-moves/SheenSweepRetry";
import { SpotlightSweepReveal as Shot33 } from "../../demos/effects/light-play-moves/SpotlightSweepReveal";
import { RadialRipplePhoneChips as Shot34 } from "../../demos/effects/radial-ripple-phone-chips/RadialRipplePhoneChips";
import { RisoMisregistrationHit as Shot35 } from "../../demos/effects/riso-print-hits/RisoMisregistrationHit";
import { ScanBracketSweep as Shot36 } from "../../demos/effects/scan-bracket-sweep/ScanBracketSweep";
import { ScanlineAnnotateFocus as Shot37 } from "../../demos/effects/scanline-annotate-focus/ScanlineAnnotateFocus";
import { ScanlineAssembleFlyin as Shot38 } from "../../demos/effects/scanline-assemble-flyin/ScanlineAssembleFlyin";
import { ImpactBurstKit as Shot39 } from "../../demos/effects/slam-entrance-moves/ImpactBurstKit";
import { KanadaPerspectiveSnap as Shot40 } from "../../demos/effects/slam-entrance-moves/KanadaPerspectiveSnap";
import { ScoreSlam as Shot41 } from "../../demos/effects/slam-entrance-moves/ScoreSlam";
import { CornerSpotlightReveal as Shot42 } from "../../demos/effects/spotlight-sweep-moves/CornerSpotlightReveal";
import { GlowWakeSleepPanel as Shot43 } from "../../demos/effects/spotlight-sweep-moves/GlowWakeSleepPanel";
import { SlideSpotlightPan as Shot44 } from "../../demos/effects/spotlight-sweep-moves/SlideSpotlightPan";
import { AutolayoutGapDial as Shot45 } from "../../demos/interaction/autolayout-gap-dial/AutolayoutGapDial";
import { DiagramCascadeBuild as Shot46 } from "../../demos/interaction/canvas-materialize-moves/DiagramCascadeBuild";
import { PanelToCanvasMaterialize as Shot47 } from "../../demos/interaction/canvas-materialize-moves/PanelToCanvasMaterialize";
import { ChipGridSingleSelectBlackout as Shot48 } from "../../demos/interaction/chip-grid-single-select-blackout/ChipGridSingleSelectBlackout";
import { CursorCastEnsemble as Shot49 } from "../../demos/interaction/collab-cursor-moves/CursorCastEnsemble";
import { GlassPillDictationTyping as Shot50 } from "../../demos/interaction/glass-pill-dictation-typing/GlassPillDictationTyping";
import { HashtagToPillMaterialize as Shot51 } from "../../demos/interaction/hashtag-to-pill-materialize/HashtagToPillMaterialize";
import { PickerCarouselFeatureCycle as Shot52 } from "../../demos/interaction/picker-carousel-feature-cycle/PickerCarouselFeatureCycle";
import { SegmentedThumbHero as Shot53 } from "../../demos/interaction/segmented-thumb-hero/SegmentedThumbHero";
import { PaletteThemeRipple as Shot54 } from "../../demos/interaction/theme-switch-moves/PaletteThemeRipple";
import { ThemeSweepToggle as Shot55 } from "../../demos/interaction/theme-switch-moves/ThemeSweepToggle";
import { TypeAndFilter as Shot56 } from "../../demos/interaction/type-and-filter/TypeAndFilter";
import { VoiceWaveformLive as Shot57 } from "../../demos/interaction/voice-waveform-live/VoiceWaveformLive";
import { CraneRiseReveal as Shot58 } from "../../demos/opening/crane-rise-reveal/CraneRiseReveal";
import { Fracture as Shot59 } from "../../demos/opening/fracture/Fracture";
import { IconFieldColorize as Shot60 } from "../../demos/opening/icon-field-colorize/IconFieldColorize";
import { LetterspaceMaterialize as Shot61 } from "../../demos/opening/letterspace-materialize/LetterspaceMaterialize";
import { MagicianCardFlourish as Shot62 } from "../../demos/opening/magician-card-flourish/MagicianCardFlourish";
import { OrbitRingTitleOpen as Shot63 } from "../../demos/opening/orbit-ring-title-open/OrbitRingTitleOpen";
import { SpotlightHeroCard as Shot64 } from "../../demos/opening/spotlight-hero-card/SpotlightHeroCard";
import { StrokeSegmentBuild as Shot65 } from "../../demos/opening/stroke-segment-build/StrokeSegmentBuild";
import { TextAsMask as Shot66 } from "../../demos/opening/text-as-mask/TextAsMask";
import { GrainDissolve as Shot67 } from "../../demos/outro/grain-dissolve/GrainDissolve";
import { LogoShrinkWordmarkLockup as Shot68 } from "../../demos/outro/logo-shrink-wordmark-lockup/LogoShrinkWordmarkLockup";
import { NeonTripleMarquee as Shot69 } from "../../demos/outro/neon-triple-marquee/NeonTripleMarquee";
import { OutroGroupPhotoLaunch as Shot70 } from "../../demos/outro/outro-group-photo-launch/OutroGroupPhotoLaunch";
import { UiStripAwayOutro as Shot71 } from "../../demos/outro/ui-strip-away-outro/UiStripAwayOutro";
import { IconFlipBloomLogo as Shot72 } from "../../demos/outro/ui-to-brand-morph/IconFlipBloomLogo";
import { InputMorphsIntoLogo as Shot73 } from "../../demos/outro/ui-to-brand-morph/InputMorphsIntoLogo";
import { PaparazziFlash as Shot74 } from "../../demos/rhythm/beat-cut-moves/PaparazziFlash";
import { BeatStepListThemeCycle as Shot75 } from "../../demos/rhythm/beat-step-list-theme-cycle/BeatStepListThemeCycle";
import { ComicPanelSplit as Shot76 } from "../../demos/rhythm/panel-grid-moves/ComicPanelSplit";
import { QuadSplitParallelScenes as Shot77 } from "../../demos/rhythm/quad-split-parallel-scenes/QuadSplitParallelScenes";
import { JumpCutPunchIn as Shot78 } from "../../demos/rhythm/rhythm-interrupt-moves/JumpCutPunchIn";
import { SakugaTimingShift as Shot79 } from "../../demos/rhythm/sakuga-timing-shift/SakugaTimingShift";
import { FreezeAnnotateReal as Shot80 } from "../../demos/rhythm/speed-ramp-freeze/FreezeAnnotateReal";
import { TrailerBumper as Shot81 } from "../../demos/rhythm/trailer-grammar-moves/TrailerBumper";
import { BottomPushStackWipe as Shot82 } from "../../demos/transition/bottom-push-stack-wipe/BottomPushStackWipe";
import { CardFlipReveal as Shot83 } from "../../demos/transition/card-flip-reveal/CardFlipReveal";
import { CardFlockTumble as Shot84 } from "../../demos/transition/card-flock-tumble/CardFlockTumble";
import { CircleMatchIris as Shot85 } from "../../demos/transition/circle-match-iris/CircleMatchIris";
import { GradientTransition as Shot86 } from "../../demos/transition/gradient-transition/GradientTransition";
import { LineCarryTransition as Shot87 } from "../../demos/transition/line-carry-transition/LineCarryTransition";
import { MosaicReframe as Shot88 } from "../../demos/transition/mosaic-reframe/MosaicReframe";
import { BarnDoorSplit as Shot89 } from "../../demos/transition/page-turn-transitions/BarnDoorSplit";
import { InkBleedReveal as Shot90 } from "../../demos/transition/print-texture-transitions/InkBleedReveal";
import { PortalWipeV2 as Shot91 } from "../../demos/transition/shot-transitions/PortalWipeV2";
import { WhipBrakeReal as Shot92 } from "../../demos/transition/shot-transitions/WhipBrakeReal";
import { GlitchDisplace as Shot93 } from "../../demos/transition/tear-streak-transitions/GlitchDisplace";
import { InvisibleCut as Shot94 } from "../../demos/transition/transition-hidden-cut/InvisibleCut";
import { LightLeakBurn as Shot95 } from "../../demos/transition/transition-hidden-cut/LightLeakBurn";
import { VersusSlam as Shot96 } from "../../demos/transition/transition-hidden-cut/VersusSlam";
import { LetterformZoom as Shot97 } from "../../demos/transition/transition-travel/LetterformZoom";
import { WhiteFlashLogoSimplifyCut as Shot98 } from "../../demos/transition/white-flash-logo-simplify-cut/WhiteFlashLogoSimplifyCut";
import { BlindsSlice as Shot99 } from "../../demos/transition/wipe-transitions/BlindsSlice";
import { BlurSlide as Shot100 } from "../../demos/typography/blur-slide/BlurSlide";
import { BraceExpand as Shot101 } from "../../demos/typography/brace-expand/BraceExpand";
import { BrandInkOpen as Shot102 } from "../../demos/typography/brand-ink-open/BrandInkOpen";
import { CountdownArcScatter as Shot103 } from "../../demos/typography/countdown-arc-scatter/CountdownArcScatter";
import { FlyingWords as Shot104 } from "../../demos/typography/flying-words/FlyingWords";
import { GlitchCycle as Shot105 } from "../../demos/typography/glitch-cycle/GlitchCycle";
import { GradientWordSweep as Shot106 } from "../../demos/typography/gradient-word-sweep/GradientWordSweep";
import { LeadWordZoomAssemble as Shot107 } from "../../demos/typography/lead-word-zoom-assemble/LeadWordZoomAssemble";
import { MarkerUnderlineTitle as Shot108 } from "../../demos/typography/marker-underline-title/MarkerUnderlineTitle";
import { OutlineWordFill as Shot109 } from "../../demos/typography/outline-word-fill/OutlineWordFill";
import { PaperTitleCard as Shot110 } from "../../demos/typography/paper-title-card/PaperTitleCard";
import { PillChipSlotCycleHandled as Shot111 } from "../../demos/typography/pill-chip-slot-cycle-handled/PillChipSlotCycleHandled";
import { TextColumnConverge as Shot112 } from "../../demos/typography/text-column-converge/TextColumnConverge";
import { TitleDemoteToLabel as Shot113 } from "../../demos/typography/title-demote-to-label/TitleDemoteToLabel";
import { LetterformDriftAssembly as Shot114 } from "../../demos/typography/type-assembly-moves/LetterformDriftAssembly";
import { SplitTextStagger as Shot115 } from "../../demos/typography/type-assembly-moves/SplitTextStagger";
import { TextOnPath as Shot116 } from "../../demos/typography/type-assembly-moves/TextOnPath";
import { LetterDropPhysics as Shot117 } from "../../demos/typography/type-entrance-moves/LetterDropPhysics";
import { FontWeightPump as Shot118 } from "../../demos/typography/type-rhythm-sync/FontWeightPump";
import { KaraokeFillSync as Shot119 } from "../../demos/typography/type-rhythm-sync/KaraokeFillSync";
import { TypewriterErrorRetype as Shot120 } from "../../demos/typography/typewriter-moves/TypewriterErrorRetype";
import { VerticalWordRollBlurCycle as Shot121 } from "../../demos/typography/vertical-word-roll-blur-cycle/VerticalWordRollBlurCycle";
import { WordRelayFilmstrip as Shot122 } from "../../demos/typography/word-relay-filmstrip/WordRelayFilmstrip";
import { WordRelayGeometry as Shot123 } from "../../demos/typography/word-relay-geometry/WordRelayGeometry";
import { AvatarBracketCarousel as Shot124 } from "../../demos/ui-entrance/avatar-bracket-carousel/AvatarBracketCarousel";
import { BezierSourceConvergeMerge as Shot125 } from "../../demos/ui-entrance/bezier-source-converge-merge/BezierSourceConvergeMerge";
import { CardStack as Shot126 } from "../../demos/ui-entrance/card-stack/CardStack";
import { Carousel3D as Shot127 } from "../../demos/ui-entrance/carousel-3d/Carousel3D";
import { ClipCardLooping as Shot128 } from "../../demos/ui-entrance/clipcard-looping/ClipCardLooping";
import { ClonerDepthEcho as Shot129 } from "../../demos/ui-entrance/cloner-depth-echo/ClonerDepthEcho";
import { DeckDealFlyin as Shot130 } from "../../demos/ui-entrance/deck-deal-flyin/DeckDealFlyin";
import { DocParkLeftPillDeal as Shot131 } from "../../demos/ui-entrance/doc-park-left-pill-deal/DocParkLeftPillDeal";
import { DocumentTypewriterReveal as Shot132 } from "../../demos/ui-entrance/document-typewriter-reveal/DocumentTypewriterReveal";
import { DrawSvgTrace as Shot133 } from "../../demos/ui-entrance/draw-svg-trace/DrawSvgTrace";
import { ContactShadowLift as Shot134 } from "../../demos/ui-entrance/element-body-moves/ContactShadowLift";
import { IntegrationHubMap as Shot135 } from "../../demos/ui-entrance/integration-hub-map/IntegrationHubMap";
import { ListReveal as Shot136 } from "../../demos/ui-entrance/list-reveal/ListReveal";
import { ListStackPress as Shot137 } from "../../demos/ui-entrance/list-stack-press/ListStackPress";
import { NeonFrameForerun as Shot138 } from "../../demos/ui-entrance/neon-frame-forerun/NeonFrameForerun";
import { NeonFrameForerunOrbit as Shot139 } from "../../demos/ui-entrance/neon-frame-orbit-drop/NeonFrameForerunOrbit";
import { PageWaterfallWall as Shot140 } from "../../demos/ui-entrance/page-waterfall-wall/PageWaterfallWall";
import { ProductCardProgressiveAssemble as Shot141 } from "../../demos/ui-entrance/product-card-progressive-assemble/ProductCardProgressiveAssemble";
import { RadialWave as Shot142 } from "../../demos/ui-entrance/radial-wave/RadialWave";
import { ResearchCardStackScroll as Shot143 } from "../../demos/ui-entrance/research-card-stack-scroll/ResearchCardStackScroll";
import { RowEmbed as Shot144 } from "../../demos/ui-entrance/row-embed/RowEmbed";
import { ValueStaggerGradient as Shot145 } from "../../demos/ui-entrance/value-stagger-gradient/ValueStaggerGradient";
import { BentoLightUp as Shot146 } from "../../demos/ui-entrance/wall-reveal-moves/BentoLightUp";
import { WireframeDrawOn as Shot147 } from "../../demos/ui-entrance/wall-reveal-moves/WireframeDrawOn";
import { PaperTitleBlurSlide as Shot148 } from "../wrapped/PaperTitleBlurSlide";

export type ShotEntry = { Component: FC<Record<string, unknown>>; durationInFrames: number; wrapped?: boolean };

export const SHOTS: Record<string, ShotEntry> = {
  "camera/basic-3d-scene/Basic3DScene": { Component: Shot0, durationInFrames: 225, wrapped: false },
  "camera/crash-zoom-punch/CrashImpactReal": { Component: Shot1, durationInFrames: 126, wrapped: false },
  "camera/crash-zoom-punch/CrashZoomReal": { Component: Shot2, durationInFrames: 132, wrapped: false },
  "camera/cursor-flyover/CursorFlyover": { Component: Shot3, durationInFrames: 240, wrapped: false },
  "camera/depth-layer-moves/MultiplaneReal": { Component: Shot4, durationInFrames: 165, wrapped: false },
  "camera/graze-face-tour/GrazeFaceTour": { Component: Shot5, durationInFrames: 150, wrapped: false },
  "camera/overhead-camera-moves/OverheadTabletopDrop": { Component: Shot6, durationInFrames: 140, wrapped: false },
  "camera/overhead-camera-moves/TiltReveal": { Component: Shot7, durationInFrames: 120, wrapped: false },
  "camera/space-camera-moves/DroneDiveLanding": { Component: Shot8, durationInFrames: 105, wrapped: false },
  "camera/space-camera-moves/ExplodedView": { Component: Shot9, durationInFrames: 170, wrapped: false },
  "camera/steep-tilt-glide/SteepTiltGlide": { Component: Shot10, durationInFrames: 120, wrapped: false },
  "camera/tension-camera-moves/BulletTimeFreezeOrbit": { Component: Shot11, durationInFrames: 170, wrapped: false },
  "camera/tension-camera-moves/PullBackIsolation": { Component: Shot12, durationInFrames: 150, wrapped: false },
  "camera/terminal-3d/Terminal3D": { Component: Shot13, durationInFrames: 246, wrapped: false },
  "data/before-after-slider-scrub/BeforeAfterSliderScrub": { Component: Shot14, durationInFrames: 150, wrapped: false },
  "data/chart-live-moves/AxisRescaleShockV2": { Component: Shot15, durationInFrames: 168, wrapped: false },
  "data/chart-live-moves/OscilloscopeStreamV2": { Component: Shot16, durationInFrames: 165, wrapped: false },
  "data/chart-live-moves/UnitDotSwarmRegroupV2": { Component: Shot17, durationInFrames: 192, wrapped: false },
  "data/gauge-readout-moves/NeedleSweepSelftest": { Component: Shot18, durationInFrames: 140, wrapped: false },
  "data/gauge-readout-moves/TapeScrollFixedPointer": { Component: Shot19, durationInFrames: 150, wrapped: false },
  "data/scroll-brake-moves/ChangelogScrollBrake": { Component: Shot20, durationInFrames: 150, wrapped: false },
  "data/timeline-travel/TimelineTravel": { Component: Shot21, durationInFrames: 160, wrapped: false },
  "effects/assemble-then-type-flyin/AssembleThenTypeFlyin": { Component: Shot22, durationInFrames: 168, wrapped: false },
  "effects/aurora-bloom-bg-flip/AuroraBloomBgFlip": { Component: Shot23, durationInFrames: 156, wrapped: false },
  "effects/brand-frame-snap/BrandFrameSnap": { Component: Shot24, durationInFrames: 140, wrapped: false },
  "effects/fui-hud-moves/ReticleLockOn": { Component: Shot25, durationInFrames: 90, wrapped: false },
  "effects/glow-flyline-moves/FlylineArc": { Component: Shot26, durationInFrames: 140, wrapped: false },
  "effects/glow-flyline-moves/GlowOrbAmbient": { Component: Shot27, durationInFrames: 170, wrapped: false },
  "effects/glow-flyline-moves/OrbFlylineRelay": { Component: Shot28, durationInFrames: 165, wrapped: false },
  "effects/icon-performance-moves/AttentionBounce": { Component: Shot29, durationInFrames: 156, wrapped: false },
  "effects/impact-feedback/AnimeImpact": { Component: Shot30, durationInFrames: 120, wrapped: false },
  "effects/impact-feedback/HitCounter": { Component: Shot31, durationInFrames: 176, wrapped: false },
  "effects/light-play-moves/SheenSweepRetry": { Component: Shot32, durationInFrames: 150, wrapped: false },
  "effects/light-play-moves/SpotlightSweepReveal": { Component: Shot33, durationInFrames: 170, wrapped: false },
  "effects/radial-ripple-phone-chips/RadialRipplePhoneChips": { Component: Shot34, durationInFrames: 168, wrapped: false },
  "effects/riso-print-hits/RisoMisregistrationHit": { Component: Shot35, durationInFrames: 120, wrapped: false },
  "effects/scan-bracket-sweep/ScanBracketSweep": { Component: Shot36, durationInFrames: 150, wrapped: false },
  "effects/scanline-annotate-focus/ScanlineAnnotateFocus": { Component: Shot37, durationInFrames: 150, wrapped: false },
  "effects/scanline-assemble-flyin/ScanlineAssembleFlyin": { Component: Shot38, durationInFrames: 156, wrapped: false },
  "effects/slam-entrance-moves/ImpactBurstKit": { Component: Shot39, durationInFrames: 140, wrapped: false },
  "effects/slam-entrance-moves/KanadaPerspectiveSnap": { Component: Shot40, durationInFrames: 120, wrapped: false },
  "effects/slam-entrance-moves/ScoreSlam": { Component: Shot41, durationInFrames: 135, wrapped: false },
  "effects/spotlight-sweep-moves/CornerSpotlightReveal": { Component: Shot42, durationInFrames: 130, wrapped: false },
  "effects/spotlight-sweep-moves/GlowWakeSleepPanel": { Component: Shot43, durationInFrames: 140, wrapped: false },
  "effects/spotlight-sweep-moves/SlideSpotlightPan": { Component: Shot44, durationInFrames: 132, wrapped: false },
  "interaction/autolayout-gap-dial/AutolayoutGapDial": { Component: Shot45, durationInFrames: 150, wrapped: false },
  "interaction/canvas-materialize-moves/DiagramCascadeBuild": { Component: Shot46, durationInFrames: 180, wrapped: false },
  "interaction/canvas-materialize-moves/PanelToCanvasMaterialize": { Component: Shot47, durationInFrames: 150, wrapped: false },
  "interaction/chip-grid-single-select-blackout/ChipGridSingleSelectBlackout": { Component: Shot48, durationInFrames: 165, wrapped: false },
  "interaction/collab-cursor-moves/CursorCastEnsemble": { Component: Shot49, durationInFrames: 156, wrapped: false },
  "interaction/glass-pill-dictation-typing/GlassPillDictationTyping": { Component: Shot50, durationInFrames: 100, wrapped: false },
  "interaction/hashtag-to-pill-materialize/HashtagToPillMaterialize": { Component: Shot51, durationInFrames: 120, wrapped: false },
  "interaction/picker-carousel-feature-cycle/PickerCarouselFeatureCycle": { Component: Shot52, durationInFrames: 108, wrapped: false },
  "interaction/segmented-thumb-hero/SegmentedThumbHero": { Component: Shot53, durationInFrames: 110, wrapped: false },
  "interaction/theme-switch-moves/PaletteThemeRipple": { Component: Shot54, durationInFrames: 156, wrapped: false },
  "interaction/theme-switch-moves/ThemeSweepToggle": { Component: Shot55, durationInFrames: 140, wrapped: false },
  "interaction/type-and-filter/TypeAndFilter": { Component: Shot56, durationInFrames: 73, wrapped: false },
  "interaction/voice-waveform-live/VoiceWaveformLive": { Component: Shot57, durationInFrames: 172, wrapped: false },
  "opening/crane-rise-reveal/CraneRiseReveal": { Component: Shot58, durationInFrames: 165, wrapped: false },
  "opening/fracture/Fracture": { Component: Shot59, durationInFrames: 156, wrapped: false },
  "opening/icon-field-colorize/IconFieldColorize": { Component: Shot60, durationInFrames: 170, wrapped: false },
  "opening/letterspace-materialize/LetterspaceMaterialize": { Component: Shot61, durationInFrames: 105, wrapped: false },
  "opening/magician-card-flourish/MagicianCardFlourish": { Component: Shot62, durationInFrames: 156, wrapped: false },
  "opening/orbit-ring-title-open/OrbitRingTitleOpen": { Component: Shot63, durationInFrames: 150, wrapped: false },
  "opening/spotlight-hero-card/SpotlightHeroCard": { Component: Shot64, durationInFrames: 172, wrapped: false },
  "opening/stroke-segment-build/StrokeSegmentBuild": { Component: Shot65, durationInFrames: 165, wrapped: false },
  "opening/text-as-mask/TextAsMask": { Component: Shot66, durationInFrames: 165, wrapped: false },
  "outro/grain-dissolve/GrainDissolve": { Component: Shot67, durationInFrames: 60, wrapped: false },
  "outro/logo-shrink-wordmark-lockup/LogoShrinkWordmarkLockup": { Component: Shot68, durationInFrames: 132, wrapped: false },
  "outro/neon-triple-marquee/NeonTripleMarquee": { Component: Shot69, durationInFrames: 150, wrapped: false },
  "outro/outro-group-photo-launch/OutroGroupPhotoLaunch": { Component: Shot70, durationInFrames: 145, wrapped: false },
  "outro/ui-strip-away-outro/UiStripAwayOutro": { Component: Shot71, durationInFrames: 144, wrapped: false },
  "outro/ui-to-brand-morph/IconFlipBloomLogo": { Component: Shot72, durationInFrames: 130, wrapped: false },
  "outro/ui-to-brand-morph/InputMorphsIntoLogo": { Component: Shot73, durationInFrames: 168, wrapped: false },
  "rhythm/beat-cut-moves/PaparazziFlash": { Component: Shot74, durationInFrames: 140, wrapped: false },
  "rhythm/beat-step-list-theme-cycle/BeatStepListThemeCycle": { Component: Shot75, durationInFrames: 140, wrapped: false },
  "rhythm/panel-grid-moves/ComicPanelSplit": { Component: Shot76, durationInFrames: 156, wrapped: false },
  "rhythm/quad-split-parallel-scenes/QuadSplitParallelScenes": { Component: Shot77, durationInFrames: 90, wrapped: false },
  "rhythm/rhythm-interrupt-moves/JumpCutPunchIn": { Component: Shot78, durationInFrames: 135, wrapped: false },
  "rhythm/sakuga-timing-shift/SakugaTimingShift": { Component: Shot79, durationInFrames: 150, wrapped: false },
  "rhythm/speed-ramp-freeze/FreezeAnnotateReal": { Component: Shot80, durationInFrames: 158, wrapped: false },
  "rhythm/trailer-grammar-moves/TrailerBumper": { Component: Shot81, durationInFrames: 140, wrapped: false },
  "transition/bottom-push-stack-wipe/BottomPushStackWipe": { Component: Shot82, durationInFrames: 170, wrapped: false },
  "transition/card-flip-reveal/CardFlipReveal": { Component: Shot83, durationInFrames: 150, wrapped: false },
  "transition/card-flock-tumble/CardFlockTumble": { Component: Shot84, durationInFrames: 135, wrapped: false },
  "transition/circle-match-iris/CircleMatchIris": { Component: Shot85, durationInFrames: 165, wrapped: false },
  "transition/gradient-transition/GradientTransition": { Component: Shot86, durationInFrames: 200, wrapped: false },
  "transition/line-carry-transition/LineCarryTransition": { Component: Shot87, durationInFrames: 190, wrapped: false },
  "transition/mosaic-reframe/MosaicReframe": { Component: Shot88, durationInFrames: 214, wrapped: false },
  "transition/page-turn-transitions/BarnDoorSplit": { Component: Shot89, durationInFrames: 150, wrapped: false },
  "transition/print-texture-transitions/InkBleedReveal": { Component: Shot90, durationInFrames: 130, wrapped: false },
  "transition/shot-transitions/PortalWipeV2": { Component: Shot91, durationInFrames: 140, wrapped: false },
  "transition/shot-transitions/WhipBrakeReal": { Component: Shot92, durationInFrames: 130, wrapped: false },
  "transition/tear-streak-transitions/GlitchDisplace": { Component: Shot93, durationInFrames: 135, wrapped: false },
  "transition/transition-hidden-cut/InvisibleCut": { Component: Shot94, durationInFrames: 110, wrapped: false },
  "transition/transition-hidden-cut/LightLeakBurn": { Component: Shot95, durationInFrames: 130, wrapped: false },
  "transition/transition-hidden-cut/VersusSlam": { Component: Shot96, durationInFrames: 105, wrapped: false },
  "transition/transition-travel/LetterformZoom": { Component: Shot97, durationInFrames: 150, wrapped: false },
  "transition/white-flash-logo-simplify-cut/WhiteFlashLogoSimplifyCut": { Component: Shot98, durationInFrames: 120, wrapped: false },
  "transition/wipe-transitions/BlindsSlice": { Component: Shot99, durationInFrames: 132, wrapped: false },
  "typography/blur-slide/BlurSlide": { Component: Shot100, durationInFrames: 120, wrapped: false },
  "typography/brace-expand/BraceExpand": { Component: Shot101, durationInFrames: 120, wrapped: false },
  "typography/brand-ink-open/BrandInkOpen": { Component: Shot102, durationInFrames: 104, wrapped: false },
  "typography/countdown-arc-scatter/CountdownArcScatter": { Component: Shot103, durationInFrames: 100, wrapped: false },
  "typography/flying-words/FlyingWords": { Component: Shot104, durationInFrames: 180, wrapped: false },
  "typography/glitch-cycle/GlitchCycle": { Component: Shot105, durationInFrames: 168, wrapped: false },
  "typography/gradient-word-sweep/GradientWordSweep": { Component: Shot106, durationInFrames: 105, wrapped: false },
  "typography/lead-word-zoom-assemble/LeadWordZoomAssemble": { Component: Shot107, durationInFrames: 84, wrapped: false },
  "typography/marker-underline-title/MarkerUnderlineTitle": { Component: Shot108, durationInFrames: 75, wrapped: false },
  "typography/outline-word-fill/OutlineWordFill": { Component: Shot109, durationInFrames: 90, wrapped: false },
  "typography/paper-title-card/PaperTitleCard": { Component: Shot110, durationInFrames: 55, wrapped: false },
  "typography/pill-chip-slot-cycle-handled/PillChipSlotCycleHandled": { Component: Shot111, durationInFrames: 150, wrapped: false },
  "typography/text-column-converge/TextColumnConverge": { Component: Shot112, durationInFrames: 180, wrapped: false },
  "typography/title-demote-to-label/TitleDemoteToLabel": { Component: Shot113, durationInFrames: 246, wrapped: false },
  "typography/type-assembly-moves/LetterformDriftAssembly": { Component: Shot114, durationInFrames: 150, wrapped: false },
  "typography/type-assembly-moves/SplitTextStagger": { Component: Shot115, durationInFrames: 130, wrapped: false },
  "typography/type-assembly-moves/TextOnPath": { Component: Shot116, durationInFrames: 160, wrapped: false },
  "typography/type-entrance-moves/LetterDropPhysics": { Component: Shot117, durationInFrames: 150, wrapped: false },
  "typography/type-rhythm-sync/FontWeightPump": { Component: Shot118, durationInFrames: 165, wrapped: false },
  "typography/type-rhythm-sync/KaraokeFillSync": { Component: Shot119, durationInFrames: 150, wrapped: false },
  "typography/typewriter-moves/TypewriterErrorRetype": { Component: Shot120, durationInFrames: 160, wrapped: false },
  "typography/vertical-word-roll-blur-cycle/VerticalWordRollBlurCycle": { Component: Shot121, durationInFrames: 150, wrapped: false },
  "typography/word-relay-filmstrip/WordRelayFilmstrip": { Component: Shot122, durationInFrames: 180, wrapped: false },
  "typography/word-relay-geometry/WordRelayGeometry": { Component: Shot123, durationInFrames: 180, wrapped: false },
  "ui-entrance/avatar-bracket-carousel/AvatarBracketCarousel": { Component: Shot124, durationInFrames: 156, wrapped: false },
  "ui-entrance/bezier-source-converge-merge/BezierSourceConvergeMerge": { Component: Shot125, durationInFrames: 168, wrapped: false },
  "ui-entrance/card-stack/CardStack": { Component: Shot126, durationInFrames: 150, wrapped: false },
  "ui-entrance/carousel-3d/Carousel3D": { Component: Shot127, durationInFrames: 168, wrapped: false },
  "ui-entrance/clipcard-looping/ClipCardLooping": { Component: Shot128, durationInFrames: 120, wrapped: false },
  "ui-entrance/cloner-depth-echo/ClonerDepthEcho": { Component: Shot129, durationInFrames: 138, wrapped: false },
  "ui-entrance/deck-deal-flyin/DeckDealFlyin": { Component: Shot130, durationInFrames: 150, wrapped: false },
  "ui-entrance/doc-park-left-pill-deal/DocParkLeftPillDeal": { Component: Shot131, durationInFrames: 174, wrapped: false },
  "ui-entrance/document-typewriter-reveal/DocumentTypewriterReveal": { Component: Shot132, durationInFrames: 150, wrapped: false },
  "ui-entrance/draw-svg-trace/DrawSvgTrace": { Component: Shot133, durationInFrames: 132, wrapped: false },
  "ui-entrance/element-body-moves/ContactShadowLift": { Component: Shot134, durationInFrames: 150, wrapped: false },
  "ui-entrance/integration-hub-map/IntegrationHubMap": { Component: Shot135, durationInFrames: 150, wrapped: false },
  "ui-entrance/list-reveal/ListReveal": { Component: Shot136, durationInFrames: 120, wrapped: false },
  "ui-entrance/list-stack-press/ListStackPress": { Component: Shot137, durationInFrames: 88, wrapped: false },
  "ui-entrance/neon-frame-forerun/NeonFrameForerun": { Component: Shot138, durationInFrames: 140, wrapped: false },
  "ui-entrance/neon-frame-orbit-drop/NeonFrameForerunOrbit": { Component: Shot139, durationInFrames: 140, wrapped: false },
  "ui-entrance/page-waterfall-wall/PageWaterfallWall": { Component: Shot140, durationInFrames: 150, wrapped: false },
  "ui-entrance/product-card-progressive-assemble/ProductCardProgressiveAssemble": { Component: Shot141, durationInFrames: 172, wrapped: false },
  "ui-entrance/radial-wave/RadialWave": { Component: Shot142, durationInFrames: 114, wrapped: false },
  "ui-entrance/research-card-stack-scroll/ResearchCardStackScroll": { Component: Shot143, durationInFrames: 144, wrapped: false },
  "ui-entrance/row-embed/RowEmbed": { Component: Shot144, durationInFrames: 68, wrapped: false },
  "ui-entrance/value-stagger-gradient/ValueStaggerGradient": { Component: Shot145, durationInFrames: 150, wrapped: false },
  "ui-entrance/wall-reveal-moves/BentoLightUp": { Component: Shot146, durationInFrames: 150, wrapped: false },
  "ui-entrance/wall-reveal-moves/WireframeDrawOn": { Component: Shot147, durationInFrames: 150, wrapped: false },
  "wrapped/PaperTitleBlurSlide/PaperTitleBlurSlide": { Component: Shot148, durationInFrames: 120, wrapped: true },
};

export const SHOT_IDS = Object.keys(SHOTS);
