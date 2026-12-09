"""Shared calibrated-photo rays for generator and reimport verification."""
import math


class PhotoCamera:
    def __init__(self, camera):
        self.location = camera['locationFt']
        self.f = camera['focalPixels']
        self.cx, self.cy = camera['principalPixels']
        y, p = camera['yawRad'], camera['pitchRad']
        self.right = (math.sin(y), -math.cos(y), 0)
        self.forward = (math.cos(y)*math.cos(p), math.sin(y)*math.cos(p), math.sin(p))
        self.up = (-math.cos(y)*math.sin(p), -math.sin(y)*math.sin(p), math.cos(p))

    def project(self, xyz):
        d = [a-b for a,b in zip(xyz,self.location)]
        dot = lambda v: sum(a*b for a,b in zip(v,d))
        k = self.f/dot(self.forward)
        return (self.cx+k*dot(self.right), self.cy-k*dot(self.up))

    def at(self, uv, axis, coordinate):
        x,y=uv
        d=[f+r*(x-self.cx)/self.f+u*(self.cy-y)/self.f for f,r,u in zip(self.forward,self.right,self.up)]
        if abs(d[axis])<1e-7:
            raise ValueError('Photo ray is nearly parallel to the fit plane')
        k=(coordinate-self.location[axis])/d[axis]
        if k<=0:
            raise ValueError('Photo mark projects behind the camera')
        return tuple(a+k*b for a,b in zip(self.location,d))

    def x_face_fit(self, quad, x):
        """Fit a rectangular unit in a vertical x-plane; quad is TL, BL, BR, TR."""
        a,b,c,d=[self.at(p,0,x) for p in quad]
        return ((a[1]+b[1])/2,(c[1]+d[1])/2,(b[2]+c[2])/2,(a[2]+d[2])/2)
