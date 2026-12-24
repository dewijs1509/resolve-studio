import React from 'react';
import { MediaPool } from '../components/MediaPool';
import { Inspector } from '../components/Inspector';
import { ProgramMonitor, SourceMonitor, useCaptionsPref } from '../components/Viewer';
import { Timeline, TimelineMeter } from '../components/Timeline';
import { AudioMeter } from '../components/AudioMeter';
import { Splitter } from '../components/UI';
import { useStore } from '../store';
import { clamp } from '../lib/time';

export function EditWorkspace() {
  const layout = useStore(s => s.layout); const setLayout = useStore(s => s.setLayout); const [caps, toggleCaps] = useCaptionsPref();
  return (
    <div className="workspace ws-edit">
      <div className="ws-edit-top">
        <div className="ws-edit-left" style={{ width: layout.editLeft }}>
          <MediaPool onNavigateAway={() => { /* stay in Edit: imported clips can be dragged or added from the pool */ }} />
        </div>
        <Splitter direction="vertical" onDrag={dx => setLayout({ editLeft: clamp(layout.editLeft + dx, 210, 460) })} />
        <div className="edit-viewers">
          <div className="edit-viewer-pane source"><SourceMonitor /></div>
          <div className="edit-viewer-pane program">
            <ProgramMonitor showCaptions={caps} onToggleCaptions={toggleCaps} guides={false} />
          </div>
        </div>
        <Splitter direction="vertical" onDrag={dx => setLayout({ editRight: clamp(layout.editRight - dx, 250, 480) })} />
        <div className="ws-edit-right" style={{ width: layout.editRight }}>
          <Inspector />
        </div>
      </div>
      <Splitter direction="horizontal" onDrag={dy => setLayout({ timelineHeight: clamp(layout.timelineHeight - dy, 250, 640) })} />
      <div className="edit-timeline" style={{ height: layout.timelineHeight }}>
        <div className="edit-tl-main"><Timeline variant="edit" /></div>
        <div className="edit-tl-meter"><AudioMeter orientation="vertical" height={Math.max(120, layout.timelineHeight - 100)} width={30} channels={2} showScale /></div>
      </div>
    </div>
  );
}
