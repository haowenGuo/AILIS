// R12 texture_00: warm midtones of ForeL and ForeR, in the same display
// RGB space used for the unlit drawings. Translate the midtone, not alpha
// or luminance contrast. Keep dark lines and specular whites intact.
export const skinToneGLSL=`
vec3 matchArmInk(vec3 ink,vec3 source){
    const vec3 forearm=vec3(246.,217.,207.);
    float weight=smoothstep(.53,.83,ink.r)*(1.-smoothstep(.93,1.,ink.g));
    return ink+weight*(forearm-source)/255.;
}`;
