# Requirements Document

## Introduction

Theremin mode is MimKit's headline feature. The user plays a virtual theremin with their hands in mid-air while the video plays, and the performance is placed on the timeline's audio track, perfectly in sync with the picture. It depends on the editor-core spec (gesture state machine, command bus, store, playback engine, timeline model).

## Requirements

### Requirement 1: Enter and leave theremin mode

**User Story:** As a user, I want a clear gesture to start and stop a theremin take, so that I control exactly when I'm recording.

#### Acceptance Criteria

1. WHEN the user holds `Open_Palm` with both hands for 600 ms in Edit mode THEN the system SHALL enter Theremin mode and show a 3-2-1 countdown.
2. WHEN the countdown ends THEN the system SHALL start playback from the playhead and start recording the take.
3. WHEN the user holds `Closed_Fist` with both hands for 600 ms THEN the system SHALL stop the take, stop playback and add the take to the timeline.
4. WHEN playback reaches the end of the timeline THEN the system SHALL stop the take automatically and add it to the timeline.
5. IF no hands are detected for more than 2 s during a take THEN the system SHALL stop the take and keep what was recorded.
6. WHEN the user presses `M` THEN the system SHALL enter or stop Theremin mode (keyboard fallback, with the mouse Y position controlling pitch for testing).
7. WHILE in Theremin mode THEN the system SHALL ignore all Edit-mode gesture commands except the stop gesture.

### Requirement 2: Playing the instrument

**User Story:** As a user, I want my hand positions to control the sound naturally, like a real theremin.

#### Acceptance Criteria

1. WHILE in Theremin mode THEN the system SHALL map the height of the right hand to pitch (higher hand = higher pitch) over three octaves, A2 (110 Hz) to A5 (880 Hz).
2. WHILE in Theremin mode THEN the system SHALL map the height of the left hand to volume (higher hand = louder).
3. WHILE in Theremin mode THEN the system SHALL map the left hand's pinch (thumb tip to index tip distance) to vibrato depth (closed pinch = no vibrato, open = maximum).
4. IF the left hand is not visible THEN the system SHALL use a default volume of 0.7 and no vibrato.
5. IF the right hand is not visible THEN the system SHALL fade the sound to silence within 100 ms.
6. THE system SHALL use only the middle 80% of the camera frame's height for mapping, so the full range is comfortably reachable.
7. THE system SHALL respond to hand movement with no more than 100 ms of perceived latency.

### Requirement 3: Sounding musical

**User Story:** As a user who can't play an instrument, I want the theremin to sound good anyway.

#### Acceptance Criteria

1. THE system SHALL snap pitch to a selected scale, with a short glide between notes. Scales: Minor pentatonic (default), Major, Natural minor, and Free (no snapping).
2. THE system SHALL smooth hand positions so pitch doesn't flutter from tracking jitter.
3. THE system SHALL offer three tones: Classic (sine), Warm (triangle through a low-pass filter), Bright (sawtooth through a low-pass filter).
4. THE system SHALL apply echo (delay with feedback) and reverb, each with an on/off setting.
5. THE system SHALL let the user change scale, tone and effects from a small settings panel (mouse/keyboard; set before a take).

### Requirement 4: Visual feedback while playing

**User Story:** As a user, I want to see what I'm playing, so that I can hit the notes I want.

#### Acceptance Criteria

1. WHILE in Theremin mode THEN the system SHALL show a vertical pitch guide next to the preview, with horizontal lines for each note of the scale and the current note name (e.g. "C4").
2. WHILE in Theremin mode THEN the system SHALL show a volume bar and a live waveform scope.
3. WHILE recording THEN the system SHALL show a recording indicator and the elapsed take time.

### Requirement 5: Takes on the timeline

**User Story:** As a user, I want my performance to land on the timeline in sync with the video, so that I can edit it like any other clip.

#### Acceptance Criteria

1. WHEN a take ends THEN the system SHALL add it as an audio clip starting at the timeline position where recording began.
2. THE take's audio SHALL be in sync with the video to within 50 ms.
3. THE audio clip SHALL display a waveform and the label "Theremin take N".
4. Adding a take SHALL be a single undoable edit.
5. Theremin takes SHALL be splittable, deletable and included in export like any other audio clip.
6. IF the take is shorter than 0.5 s THEN the system SHALL discard it and show a hint.

### Requirement 6: Mixing during a take

**User Story:** As a user, I want to hear the video while I play, without it drowning me out.

#### Acceptance Criteria

1. WHILE recording a take THEN the system SHALL play the video's own audio at reduced volume (30% by default, adjustable in settings) and existing audio clips at normal volume.
2. THE recorded take SHALL contain only the theremin sound, not the video audio or microphone.
