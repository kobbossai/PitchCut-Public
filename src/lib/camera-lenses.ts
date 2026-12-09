
type Camera = Pick<MediaDeviceInfo,'kind'|'deviceId'|'label'>

export function rearLensOptions<T extends Camera>(devices: T[]) {
  const cameras = devices.filter(device => device.kind === 'videoinput' && device.deviceId && device.label)
  const ultraWide = cameras.find(camera => /\bultra[\s-]*wide\b/i.test(camera.label) && !/\b(front|selfie|face)\b/i.test(camera.label))
  const standard = cameras.find(camera => /\b(back|rear)\b/i.test(camera.label) && !/\b(ultra|telephoto|dual|triple|virtual|macro)\b/i.test(camera.label))
  return { ultraWide, standard }
}
