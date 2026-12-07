# Pressed steel shell. The rear and sides shade the neck, while the front clears the brow.
def shell(name,rows,mat):
    n=24;v=[];faces=[]
    for r,(rx,ry,z,drop) in enumerate(rows):
        for i in range(n):
            a=2*pi*i/n
            v.append((rx*sin(a),-.063-ry*cos(a),z-drop*(1-cos(a))/2-.004*drop/.045*sin(a)**2))
            if r:
                j=(r-1)*n+i;k=(r-1)*n+(i+1)%n;faces.append((j,k,k+n,j+n))
    faces.extend([tuple(reversed(range(n))),tuple(range(len(v)-n,len(v)))])
    return put(name,v,faces,mat)
shell('Helmet • pressed crown',[(.142,.158,1.746,.038),(.146,.159,1.764,.025),(.138,.151,1.801,.013),(.125,.138,1.843,.005),(.094,.108,1.878,0),(.050,.065,1.894,0),(.012,.017,1.899,0)],'steel')
shell('Helmet • rolled skirt',[(.150,.176,1.735,.044),(.156,.18,1.739,.044),(.157,.181,1.745,.042),(.145,.159,1.758,.027)],'rim')
for sign in [-1,1]:
    oval('Helmet rivet',(sign*.140,-.068,1.766),(.007,.009,.008),'rim',8,3)
    path=[(sign*.130,-.058,1.716),(sign*.117,-.083,1.662),(sign*.104,-.098,1.614),(sign*.079,-.108,1.575),(sign*.046,-.104,1.547),(0,-.091,1.538)]
    verts=[]
    for x,y,z in path:verts.extend([(x,y-.009,z+.001),(x,y+.009,z-.001)])
    put('Helmet • chin strap',verts,[(j,j+1,j+3,j+2) for j in range(0,len(verts)-2,2)],'hide')
