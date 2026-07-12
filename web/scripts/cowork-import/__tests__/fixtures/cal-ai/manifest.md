# Run Manifest — Cal AI founder Zach Yadegari

## Source
- Title: Cal AI founder Zach Yadegari (founder profile / interview)
- URL / file: https://www.youtube.com/watch?v=OsN_MJopMxc
- Author/channel: YouTube (publisher caption track)
- Duration: ~00:09:11

## Source record
- Path chosen: captions (publisher track, timestamped)
- Date: 2026-06-25

## Pipeline log
| Phase | Tool/method | Result | Notes |
|-------|-------------|--------|-------|
| Ingest | captions (youtube-transcript-api) | ok | 175 segments |
| Transcribe | captions | ok | timestamps: yes |
| Extract | manual | 5 processes | 4 withheld items; verdict: Partially gatekept |
| Visualize | youtube-video-screenshot | skipped | no on-screen artifact hinges on a step; talking-head profile |
| Generate | templates | 00-overview, sops/01-05, 10-playbook, 20-gaps-and-gatekeeping | |
| QA | manual (qa_check.py script had a pre-existing syntax error) + editorial | ok | no High-severity issues |

## Traceability key
- `[T=HH:MM:SS]` tags map to the timestamps in `transcript.txt` (single source of truth).

## Attribution
All deliverables describe a playbook recounted by Zach Yadegari (co-founder/CEO, Cal AI) in the source video above. Credit the source video and its author.
