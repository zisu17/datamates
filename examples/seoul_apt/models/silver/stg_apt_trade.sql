-- 아파트 매매 실거래. 한 행이 거래 한 건이다.
--
-- 원천은 (지역, 계약월) 전체를 통째로 주므로 다시 받을 때마다 같은 거래가 또 쌓인다. 여기서 한 건으로 접는다.
-- 고유키가 없어 식별 컬럼을 모아 만든다. 금액은 뺀다 — 해제나 금액 정정으로 다시 온 같은 거래가 갈라지기 때문이다.
with typed as (
    select
        {{ blank_to_null('sggCd') }}                            as sigungu_code,
        {{ blank_to_null('umdNm') }}                            as legal_dong,
        {{ blank_to_null('aptNm') }}                            as apt_name,
        {{ blank_to_null('aptDong') }}                          as apt_dong,
        {{ blank_to_null('jibun') }}                            as jibun,
        make_date(int(dealYear), int(dealMonth), int(dealDay))  as deal_date,
        {{ manwon('dealAmount') }}                              as deal_amount_manwon,
        cast({{ blank_to_null('excluUseAr') }} as decimal(10, 3)) as exclusive_area_m2,
        int({{ blank_to_null('`floor`') }})                     as floor_no,
        int({{ blank_to_null('buildYear') }})                   as build_year,
        coalesce(trim(cdealType) = 'O', false)                  as is_cancelled,
        {{ yy_dot_date('cdealDay') }}                           as cancel_date,
        {{ yy_dot_date('rgstDate') }}                           as register_date,
        {{ blank_to_null('dealingGbn') }}                       as deal_type,
        {{ blank_to_null('slerGbn') }}                          as seller_type,
        {{ blank_to_null('buyerGbn') }}                         as buyer_type,
        cast(_ingested_at as timestamp)                         as ingested_at
    from {{ source('raw', 'apt_trade') }}
),

keyed as (
    select {{ dbt_utils.generate_surrogate_key(['sigungu_code', 'legal_dong', 'apt_name', 'apt_dong', 'jibun', 'deal_date',
                                                'exclusive_area_m2', 'floor_no']) }} as trade_key, *
    from typed
)

select * from keyed
-- 나중에 받은 것이 이긴다. 한 응답 안에 원본과 해제 반영본이 함께 오기도 해서, 같은 때 받았으면 해제 쪽을 남긴다.
qualify row_number() over (partition by trade_key order by ingested_at desc, is_cancelled desc, deal_amount_manwon desc) = 1
