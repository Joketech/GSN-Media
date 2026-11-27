// Physical print dimensions in PDF points (72 points per inch).
// Pixel render scale controls sharpness, never the paper size.
const mm=value=>value*72/25.4;
const paper={
 'print-a4':[mm(210),mm(297)],
 'print-a4-landscape':[mm(297),mm(210)],
 'print-a5':[mm(148),mm(210)],
 'print-letter':[612,792],
 'print-invite':[360,504]
};
export function pdfPageSize(design){
 if(paper[design.platform])return [...paper[design.platform]];
 const {w,h}=design.size||{};
 if(!Number.isFinite(w)||!Number.isFinite(h)||w<=0||h<=0)throw Error('A valid design size is required for PDF export.');
 // Preserve the existing digital-page dimensions for social and screen designs.
 return [w*.375,h*.375];
}
