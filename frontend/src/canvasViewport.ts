import type {FitViewOptions} from '@xyflow/react'

// Leave space for the floating controls when fitting, while keeping the entire canvas pannable.
export const canvasFit={
 padding:{top:'36px',right:'34px',bottom:'142px',left:'34px'},
 maxZoom:1.15,
} satisfies Pick<FitViewOptions,'padding'|'maxZoom'>
