/* Executes only our generated replacement instructions, with synthetic inputs
 * and our own return stubs. No firmware instruction or process is executed. */
#include <assert.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/mman.h>
#include <unistd.h>
#include "../patch/backports/on_ramp.h"
#if !defined(__x86_64__)
#error Build this offline instruction test for x86_64
#endif
extern unsigned invoke_backport(void *entry, void *input);
static uint32_t read32(FILE *f) {
    unsigned char b[4]; assert(fread(b,1,4,f)==4);
    return (uint32_t)b[0]|((uint32_t)b[1]<<8)|((uint32_t)b[2]<<16)|((uint32_t)b[3]<<24);
}
int main(int argc, char **argv) {
    const uint32_t base=0x1d9000, size=0x380000;
    unsigned char *mem, input[0x100];
    const uint32_t sites[]={0x1d9840,0x1d98b0,0x1d9988,0x1d9a18,0x1d9a30};
    const uint32_t lengths[]={112,48,32,18,18};
    int angle, mode, present, side, angle_present, kind;
    unsigned long count=0;
    assert(argc==2);
    FILE *f=fopen(argv[1],"rb");assert(f);
    mem=mmap(NULL,size,PROT_READ|PROT_WRITE,MAP_PRIVATE|MAP_ANON,-1,0);
    assert(mem!=MAP_FAILED);
    assert(read32(f)==5);
    for(unsigned i=0;i<5;i++) {
        uint32_t va=read32(f), n=read32(f);
        assert(va==sites[i] && n==lengths[i]);
        assert(fread(mem+va-base,1,n,f)==n);
    }
    assert(fgetc(f)==EOF);fclose(f);
    /* Native output constructor is replaced by mov edx,eax; ret.
     * Native epilogue is replaced by mov ebp,eax; ret. */
    memcpy(mem+0x1d9787-base,"\x89\xd0\xc3",3);
    memcpy(mem+0x1d9685-base,"\x89\xe8\xc3",3);
    long page=sysconf(_SC_PAGESIZE);assert(page>0);
    assert(mprotect(mem,(size_t)page,PROT_READ|PROT_EXEC)==0);
    memset(input,0,sizeof input);
    for(mode=0;mode<=1;mode++) {
        mem[0x556b60-base]=(unsigned char)mode;
        for(present=0;present<=1;present++) for(side=0;side<=2;side++) {
            memcpy(input+0x98,&side,4);input[0x9c]=(unsigned char)present;
            for(angle_present=0;angle_present<=1;angle_present++) {
                input[0xc2]=(unsigned char)angle_present;
                for(angle=-32768;angle<=32767;angle++) {
                    int16_t v=(int16_t)angle;memcpy(input+0xc0,&v,2);
                    for(kind=0;kind<3;kind++) {
                        unsigned expected;
                        if(kind==0) {
                            struct cp_branch_selection r=cp_backport_on_ramp(
                                mode?CP_MODE_HIGHWAY_IN:CP_MODE_FORK,angle_present,v,present,(uint32_t)side);
                            expected=r.result==CP_BRANCH_OK?r.branch_type:0;
                        } else if(present && side>1) expected=0;
                        else if(kind==1 && mode) expected=present && side==1?6:7;
                        else expected=present && side==1?1:2;
                        assert(invoke_backport(mem+sites[kind]-base,input)==expected);
                        count++;
                    }
                }
            }
        }
    }
    munmap(mem,size);
    printf("Generated x86-64 patch: %lu cases match policy; all three entries tested\n",count);
    return 0;
}
