# Requirements Document

## Introduction

The editor core is the foundation of MimKit: camera and hand tracking, the gesture system, the media bin, a single-track timeline with a playhead, playback, splitting, undo, and export to WebM. The theremin and air-writing features (separate specs) build on the command bus, gesture state machine, timeline model and exporter defined here.

## Requirements

### Requirement 1: Start and permissions

**User Story:** As a user, I want one Start button that sets everything up, so that I can then work without touching the keyboard or mouse.

#### Acceptance Criteria

1. WHEN the app loads THEN the system SHALL show a single "Start" button and a short explanation of what the app needs (camera access).
2. WHEN the user clicks Start THEN the system SHALL request camera permission, create/resume the AudioContext, and load the gesture model, showing a loading indicator.
3. IF camera permission is denied THEN the system SHALL show a clear message and keep the keyboard/mouse fallback usable.
4. IF the gesture model fails to load THEN the system SHALL show an error with a retry button.

### Requirement 2: Hand tracking and feedback

**User Story:** As a user, I want to see what the camera sees and which gesture it recognises, so that I trust the system and can correct my hand position.

#### Acceptance Criteria

1. WHEN tracking is running THEN the system SHALL display a mirrored webcam preview with the hand skeleton drawn over each detected hand.
2. WHEN a gesture is recognised THEN the system SHALL display its name and the current mode in the HUD.
3. WHILE the user holds a command gesture THEN the system SHALL show a progress ring that fills over the dwell time.
4. THE system SHALL run hand tracking at a target of 30 frames per second and process up to two hands.

### Requirement 3: Gesture command safety

**User Story:** As a user, I want gestures to trigger only when I mean them, so that random hand movement doesn't wreck my edit.

#### Acceptance Criteria

1. WHEN a command gesture is held with a stable label for the dwell time (default 400 ms) THEN the system SHALL fire its command exactly once.
2. IF the gesture label changes before the dwell time completes THEN the system SHALL cancel the pending command and reset the progress ring.
3. AFTER a command fires THEN the system SHALL NOT fire it again until the hand shows a different gesture or no hand is detected (cooldown).
4. THE system SHALL ignore gestures with a recognition score below a configurable threshold (default 0.6).
5. WHEN the user opens the help overlay (keyboard `?` or holding `ILoveYou` with both hands) THEN the system SHALL show a cheat sheet of all gestures.

### Requirement 4: Media bin

**User Story:** As a user, I want to load my video files once, so that I can then place them on the timeline with gestures.

#### Acceptance Criteria

1. WHEN the user drags video files onto the page or clicks "Add media" THEN the system SHALL add them to the media bin with a thumbnail, name and duration.
2. WHEN the bin contains items THEN the system SHALL highlight one as selected.
3. WHEN the user holds `Thumb_Up` in Edit mode THEN the system SHALL select the next item in the bin (wrapping around).

### Requirement 5: Drop a clip onto the timeline

**User Story:** As a user, I want a gesture that drops the selected video onto the timeline, so that I can build an edit hands-free.

#### Acceptance Criteria

1. WHEN the user holds `Closed_Fist` in Edit mode and a bin item is selected THEN the system SHALL append the full clip to the end of the video track.
2. WHEN a clip is placed THEN the system SHALL show a brief animation from the bin to the timeline.
3. IF the bin is empty THEN the system SHALL show a hint asking the user to add media.

### Requirement 6: Scrub the playhead

**User Story:** As a user, I want to move the playhead by moving my finger, so that I can position edits precisely.

#### Acceptance Criteria

1. WHILE the user shows `Pointing_Up` in Edit mode THEN the system SHALL enter Scrub mode and move the playhead relative to the horizontal movement of the index fingertip.
2. THE system SHALL map a full sweep across the camera frame to the visible timeline duration, multiplied by a sensitivity setting.
3. THE system SHALL smooth fingertip movement so the playhead does not jitter.
4. WHILE scrubbing THEN the system SHALL update the preview frame to match the playhead.
5. WHEN the user stops pointing THEN the system SHALL leave the playhead where it is and return to Edit mode.

### Requirement 7: Play and pause

**User Story:** As a user, I want to play and pause with a gesture, so that I can review my edit.

#### Acceptance Criteria

1. WHEN the user holds `Open_Palm` in Edit mode THEN the system SHALL toggle play/pause from the playhead position.
2. WHILE playing THEN the system SHALL play video clips and audio clips in sync and draw text overlays at their times.
3. WHEN playback reaches the end of the timeline THEN the system SHALL stop.

### Requirement 8: Split

**User Story:** As a user, I want a "scissors" gesture to split the clip under the playhead.

#### Acceptance Criteria

1. WHEN the user holds `Victory` in Edit mode and the playhead is inside a video or audio clip THEN the system SHALL split that clip into two at the playhead.
2. IF the playhead is within 0.1 s of a clip edge THEN the system SHALL NOT split and SHALL show a hint.
3. WHEN a split happens THEN the system SHALL briefly highlight the cut point.

### Requirement 9: Delete and undo

**User Story:** As a user, I want to undo mistakes and remove unwanted pieces.

#### Acceptance Criteria

1. WHEN the user holds `Thumb_Down` in Edit mode THEN the system SHALL undo the last edit.
2. THE system SHALL support undo for every timeline change (place, split, delete, add audio, add text).
3. WHEN the user holds `Closed_Fist` with both hands in Edit mode THEN the system SHALL delete the clip under the playhead and close the gap (ripple delete).
4. THE system SHALL support redo via keyboard (Ctrl/Cmd+Shift+Z).

### Requirement 10: Timeline display

**User Story:** As a user, I want to see my edit laid out on a timeline.

#### Acceptance Criteria

1. THE system SHALL display a video track, an audio track and a text track with a time ruler and a playhead.
2. THE system SHALL show video clips with a thumbnail, audio clips with a waveform, and text overlays with their text.
3. THE system SHALL keep the playhead visible, auto-scrolling the timeline when needed.

### Requirement 11: Export

**User Story:** As a user, I want to export my edit as a video file.

#### Acceptance Criteria

1. WHEN the user holds `ILoveYou` with one hand for 1.5 s in Edit mode (longer dwell to prevent accidents) or presses the Export button THEN the system SHALL render the timeline to a WebM file.
2. THE export SHALL include video clips, text overlays and all audio clips mixed together.
3. WHILE exporting THEN the system SHALL show progress and disable editing.
4. WHEN export finishes THEN the system SHALL download the file.

### Requirement 12: Keyboard fallback

**User Story:** As a developer or a user in poor lighting, I want every gesture command available from the keyboard.

#### Acceptance Criteria

1. THE system SHALL provide: Space (play/pause), ←/→ (scrub 1 s, Shift for 0.1 s), Enter (drop selected clip), Tab (next bin item), S (split), Delete (ripple delete), Ctrl/Cmd+Z (undo), E (export), `?` (help).
2. Keyboard shortcuts SHALL dispatch the same commands as their gestures.
