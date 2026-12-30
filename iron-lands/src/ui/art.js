// Малюнки: значки та споруди. Світло падає зліва згори.

const icon = (id, body) => `<symbol id="i-${id}" viewBox="0 0 24 24">${body}</symbol>`;

export const ICONS = `<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs>
${icon('march', '<path d="M7 2.5h7v8.2l5.1 2.6c1.2.6 1.9 1.8 1.9 3.1V18H7z"/><path d="M6 19.5h15V22H6z"/>')}
${icon('attack', '<path d="M21.5 2.5 20.4 8l-9.2 9.2-3.4-3.4L17 4.600z"/><path d="m5.600 12.400 6 6-1.700 1.700-1.900-1.900-3 3-2.200-2.200 3-3-1.900-1.900z"/>')}
${icon('defence', '<path d="M12 1.800 20.500 5v6.300c0 5-3.500 8.900-8.500 10.900-5-2-8.500-5.900-8.500-10.900V5z"/>')}
${icon('reserve', '<path d="M8.500 2h7l-1.700 3.600h-3.600z"/><path d="M9.800 7h4.400c4 2 6.300 5.600 6.300 9.200 0 3.900-3.200 5.800-8.500 5.800s-8.500-1.900-8.500-5.800C3.500 12.600 5.800 9 9.800 7z"/>')}
${icon('wild', '<path d="m12 1.800 3.100 6.700 7.300.9-5.400 5 1.400 7.200L12 18l-6.400 3.600L7 14.400l-5.400-5 7.300-.9z"/>')}
${icon('spark', '<path d="M14 1.500 3.500 13.800h6.700L8.500 22.500 20 9.600h-7.200z"/>')}
${icon('wall', '<path d="M2 8V4h4v2h4V4h4v2h4V4h4v4z"/><path d="M2 9.500h9V14H2zM12.500 9.500H22V14h-9.500zM2 15.500h5V20H2zM8.500 15.500h7V20h-7zM17 15.500h5V20h-5z"/>')}
${icon('eye', '<path d="M12 5C6.500 5 2.600 8.900 1 12c1.600 3.100 5.500 7 11 7s9.400-3.900 11-7c-1.600-3.100-5.500-7-11-7zm0 11.500a4.500 4.500 0 1 1 0-9 4.500 4.500 0 0 1 0 9z"/><circle cx="12" cy="12" r="2.300"/>')}
${icon('raid', '<path d="M10.500 7.500 12 6l1.500 1.500A8 8 0 1 1 6 9.800zM13 5l3-3 1.500 1.500-3 3z"/>')}
${icon('fix', '<path d="M21.500 6.500 18 10l-4-4 3.500-3.500a6 6 0 0 0-7.700 7.700L2.500 17.500a2.800 2.800 0 1 0 4 4l7.300-7.300a6 6 0 0 0 7.700-7.700z"/>')}
${icon('back', '<path d="M14.500 4 6.500 12l8 8 2-2-6-6 6-6z"/>')}
${icon('menu', '<path d="M3 5h18v2.500H3zM3 10.800h18v2.500H3zM3 16.500h18V19H3z"/>')}
${icon('close', '<path d="m5.300 3.500 6.700 6.700 6.700-6.700 1.800 1.800-6.700 6.700 6.700 6.700-1.800 1.800-6.700-6.700-6.700 6.700-1.800-1.800 6.700-6.700-6.700-6.700z"/>')}
${icon('check', '<path d="m9.500 18.500-6-6 2-2 4 4 9-9 2 2z"/>')}
</defs></svg>`;

export const ico = (id, cls = '') => `<svg class="ico ${cls}" aria-hidden="true"><use href="#i-${id}"/></svg>`;

// Споруди й рельєф. Центр малюнка в точці 0,0.
const sym = (id, body) => `<g id="${id}">${body}</g>`;
const shade = 'rgba(8,24,28,.3)';
const lit = 'rgba(255,255,255,.34)';

export const SPRITES = `<defs>
${sym('s-tree', `<path d="M3 9 15 9 9 6z" fill="${shade}"/><path d="M0-13 8 8H-8z" fill="rgba(14,44,38,.62)"/><path d="M0-13-8 8H-1z" fill="${lit}"/><path d="M-1.300 8h2.600v4h-2.600z" fill="rgba(40,24,10,.7)"/>`)}
${sym('s-forest', `<use href="#s-tree" x="-17" y="2"/><use href="#s-tree" x="15" y="0"/><use href="#s-tree" x="-1" y="9"/>`)}
${sym('s-hills', `<path d="M-32 14C-26-6-10-8-2 14z" fill="rgba(14,44,38,.38)"/><path d="M-32 14C-28 0-20-4-17-1c-6 3-7 9-7 15z" fill="${lit}"/><path d="M-10 16C-2-14 20-14 30 16z" fill="rgba(14,44,38,.5)"/><path d="M-10 16C-4-6 4-9 9-6 0 0-1 8-1 16z" fill="${lit}"/>`)}
${sym('s-field', `<path d="M-27 13-15-9h32l12 22z" fill="rgba(255,240,170,.42)"/><path d="m-20 13 9-22M-8 13l5-22M5 13V-9M17 13 9-9" stroke="rgba(14,44,38,.38)" stroke-width="2.200"/><path d="M14 2h13l-6-8z" fill="rgba(60,30,10,.62)"/><path d="M16 2h9v9h-9z" fill="#f6efdf"/><path d="M21 2h4v9h-4z" fill="#cfc4ab"/>`)}
${sym('s-lake', `<path d="M-26 5c0-9 14-14 28-12 14 1 25 6 24 13-1 8-15 11-28 10-13 0-24-3-24-11z" fill="#2f97a4"/><path d="M-26 5c0-9 14-14 28-12 14 1 25 6 24 13-8-10-42-12-52-1z" fill="rgba(8,40,48,.35)"/><path d="M-12 6h13M3 10h12" stroke="#c9f0ee" stroke-width="2" stroke-linecap="round"/>`)}
${sym('s-rocks', `<path d="m-26 14 6-17 12-4 9 9 3 12z" fill="#8d9698"/><path d="m-8-7 9 9 3 12h-9z" fill="${shade}"/><path d="m2 16 5-12 11-3 10 8 1 7z" fill="#a9b2b2"/><path d="m18 1 10 8 1 7H20z" fill="${shade}"/>`)}
${sym('s-castle', `<path d="M-26 17h60L22 8z" fill="${shade}"/>
<path d="M-18-5h36v22h-36z" fill="#efe9da"/><path d="M4-5h14v22H4z" fill="#c9c0aa"/><path d="M-18-5v-5h6v3h6v-3h5v3h5v-3h6v3h2v-3h6v5z" fill="#f7f2e6"/>
<path d="M-27-13h12v30h-12zM15-13h12v30H15z" fill="#f7f2e6"/><path d="M-19-13h4v30h-4zM22-13h5v30h-5z" fill="#c9c0aa"/>
<path d="m-30-12 9-15 9 15zM12-12l9-15 9 15z" fill="var(--roof)"/><path d="m-21-27 9 15h-6zM21-27l9 15h-7z" fill="${shade}"/>
<path d="M-6 17V7a6 6 0 0 1 12 0v10z" fill="#3a2f28"/>`)}
${sym('s-heart', `<path d="M-34 18h74L24 6z" fill="${shade}"/><path d="M-34 18-8-24 2-12 10-30l28 48z" fill="#77838a"/><path d="M-34 18-8-24l3 12-9 30z" fill="#9aa6ab"/><path d="m10-30 28 48H10l4-20z" fill="#56626a"/>
<path d="m10-30 9 16-6 4-4-5-5 5-1.500-6.500zM-8-24l5.500 6.700-3 5.300-4-3-4 4z" fill="#fbfdfc"/><path d="m10-30 9 16-6 4z" fill="#cfdadd"/>
<path d="m-20 9 7-5 3 6 6-4M14 8l6-5 4 7" stroke="#f08a34" stroke-width="3" fill="none" stroke-linejoin="round"/>`)}
${sym('s-forge', `<path d="M-24 17h56L22 9z" fill="${shade}"/><path d="M-25-8h11v25h-11z" fill="#a4553c"/><path d="M-18-8h4v25h-4z" fill="#7c3b28"/><path d="M-27-11h15v5h-15z" fill="#c26a4d"/>
<path d="M-19-14c-5-3-2-8 1-8-1-5 6-8 9-4 5-1 6 6 1 7-1 4-7 6-11 5z" fill="rgba(255,255,255,.72)"/>
<path d="M-11-6h29l9 3c-4 6-10 8-16 8l2 7h6v5H-6v-5h6l2-7C-6 4-11 0-11-6z" fill="#46525a"/><path d="M-11-6h29l9 3H-10z" fill="#c4d0d4"/><path d="m11 5 2 7h6v5H8V5z" fill="${shade}"/>`)}
${sym('s-tower', `<path d="M-10 18h40L12 8z" fill="${shade}"/><path d="M-11 18-9-14H9l2 32z" fill="#efe9da"/><path d="M1-14h8l2 32H3z" fill="#c4bba5"/><path d="M-13-14v-9h5v4h5v-4h6v4h5v-4h5v9z" fill="#f7f2e6"/><path d="M3-19h5v-4h5v9H3z" fill="#cfc6b1"/>
<path d="M-3-6h5v8h-5zM-4 18V10a4 4 0 0 1 8 0v8z" fill="#3a2f28"/>`)}
${sym('s-ruins', `<path d="M-25 16h54L20 9z" fill="${shade}"/><path d="M-24 16v-22l4-3 4 5v20zM-7 16V-1l5-5 4 3v19zM12 16V-13l9-1v30z" fill="#f2ecdd"/><path d="M-19-7l3 3v20h-3zM-1-5l3 2v19h-3zM17-14h4v30h-4z" fill="#c4bba5"/><path d="M9-18h15v5H9zM-27 13h13v4h-13zM-9 13h14v4H-9zM9 13h15v4H9z" fill="#fbf7ec"/>`)}
${sym('s-loot', `<path d="M0-8 2.500-2.500 8 0 2.500 2.500 0 8-2.500 2.500-8 0l5.500-2.500z" fill="#ffd84d"/>`)}
${sym('s-wall', `<path d="M-7 5V-5h3.500v2.500h2V-5h3v2.500h2V-5H7V5z" fill="#fbf7ec" stroke="#4a4236" stroke-width="1"/>`)}
</defs>`;
