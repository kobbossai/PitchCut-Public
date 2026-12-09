type Box={x:number;y:number;width:number;height:number};
export function detectInstagramStamp(rgba:Uint8ClampedArray,w:number,h:number):{status:'candidate';region:Box&{glyph:{x:number;y:number;w:number;h:number};handle:Box}}|{status:'no-match'|'ambiguous'|'unsupported'};
