declare module "utif" {
  type IFD = { t256?: number[]; t257?: number[]; [key: string]: unknown };
  const UTIF: {
    decode(data: ArrayBuffer): IFD[];
    decodeImage(data: ArrayBuffer, ifd: IFD): void;
    toRGBA8(ifd: IFD): Uint8Array;
  };
  export default UTIF;
}
