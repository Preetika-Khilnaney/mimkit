# Requirements Document

## Introduction

Air-writing lets the user add text to the video by writing in the air with their index finger. The ink appears on the video frame live as they write. When they finish, the system tries to recognise the word and offers it as typed text, or keeps the handwriting itself as the overlay. It depends on the editor-core spec (gesture state machine, store, playback engine, text track).

## Requirements

### Requirement 1: Enter and leave air-writing mode

**User Story:** As a user, I want a gesture to start writing text, so that I can caption my video without a keyboard.

#### Acceptance Criteria

1. WHEN the user holds `ILoveYou` with one hand for 600 ms and releases it before 1.5 s in Edit mode THEN the system SHALL pause playback and enter Air-writing mode.
2. WHILE in Air-writing mode THEN the system SHALL show a framed writing area over the preview and a hint ("Point to write · Open palm to finish · Fist to cancel").
3. WHEN the user holds `Closed_Fist` for 500 ms THEN the system SHALL cancel, discard the ink and return to Edit mode.
4. WHEN the user presses `T` THEN the system SHALL enter Air-writing mode with the mouse acting as the pen (keyboard fallback).

### Requirement 2: Writing in the air

**User Story:** As a user, I want to see my writing appear on the video as I write.

#### Acceptance Criteria

1. WHILE the user shows `Pointing_Up` in Air-writing mode THEN the system SHALL draw ink following the index fingertip, live on the preview frame.
2. WHEN the user stops pointing (any other gesture or no hand) THEN the system SHALL lift the pen, so the next pointing starts a new stroke.
3. THE system SHALL smooth the fingertip path and draw it as a continuous, rounded line.
4. THE system SHALL map the middle 70% of the camera frame to the full video frame, so the user can reach every part without stretching.
5. THE system SHALL show a cursor dot at the fingertip position even when the pen is lifted.

### Requirement 3: Finishing and recognition

**User Story:** As a user, I want my handwriting turned into clean text when possible, and kept as handwriting when not.

#### Acceptance Criteria

1. WHEN the user holds `Open_Palm` for 500 ms in Air-writing mode with at least one stroke THEN the system SHALL run handwriting recognition on the ink.
2. WHILE recognition runs THEN the system SHALL show a progress indicator.
3. WHEN recognition finishes THEN the system SHALL show the recognised text and offer: `Thumb_Up` = use typed text, `Thumb_Down` = keep handwriting, `Closed_Fist` = cancel.
4. IF recognition returns nothing or confidence below 40% THEN the system SHALL say so and offer only "keep handwriting" or "cancel".
5. THE system SHALL load the recognition engine in the background when the app starts, so the first recognition isn't slow.

### Requirement 4: Text overlay on the timeline

**User Story:** As a user, I want the text to appear in my video at the moment I wrote it.

#### Acceptance Criteria

1. WHEN the user accepts THEN the system SHALL add a text overlay starting at the playhead with a default duration of 3 s.
2. IF the user chose typed text THEN the system SHALL render it as clean text (white with a dark outline) at the bottom centre of the frame.
3. IF the user chose handwriting THEN the system SHALL render the ink exactly where it was written.
4. THE overlay SHALL appear on the text track, be undoable as one edit, be removable with ripple delete when the playhead is on it and nothing else is, and be included in export.
